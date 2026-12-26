import { GoogleGenAI } from '@google/genai';
import { config } from './config.js';
import type { BallEvent, InningsFacts, MatchFacts } from './types.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

const PROFANITY_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\b(fuck|fucking|fucker|motherfucker|mf|stfu|gtfo)\b/i, reason: 'Profanity is not allowed in fan chat.' },
  { pattern: /\b(shit|bullshit|shitty|dipshit|shithole|crap|wtf)\b/i, reason: 'Profanity is not allowed in fan chat.' },
  { pattern: /\b(bitch|bitches|bastard|bastards|ass|asshole|assholes|dickhead|dumbass|jackass|cunt|whore|slut|prick|wanker|twat)\b/i, reason: 'Abusive language is not allowed in fan chat.' },
  { pattern: /\b(nigger|nigga|faggot|fag|retard|retarded|chink|spic|kike|tranny|dyke|shemale|homo|homosexual|gay|lesbian|queer)\b/i, reason: 'Hate speech, slurs, or identity-based insults are prohibited in fan chat.' },
  { pattern: /\b(kill yourself|kys|go die|hope you die|shoot you|murder you)\b/i, reason: 'Harassment or violent threats are prohibited.' },
  { pattern: /\b(idiot|idiots|moron|morons|loser|losers|scumbag|trash human|stupid idiot|you suck)\b/i, reason: 'Personal abuse is not allowed in fan chat.' },
  { pattern: /\b(u\s+are|u\s*r|ur|you\s+are|you'?re)\s+(a\s+)?(stupid|dumb|ugly|trash|garbage|pathetic|worthless|clown|fool|noob|cheater)\b/i, reason: 'Personal abuse is not allowed in fan chat.' },
];

export function checkDeterministicModeration(text: string): ModerationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  for (const rule of PROFANITY_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

let llmCooldownUntilMs = 0;

function parseRetryDelayMs(errText: string): number {
  const secMatch = errText.match(/retry in\s+([\d.]+)s/i) ?? errText.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (secMatch) {
    const secs = Math.ceil(Number(secMatch[1]));
    if (Number.isFinite(secs) && secs > 0) return Math.min(120_000, secs * 1000);
  }
  return 35_000;
}

function handleRateLimit(errText: string): void {
  const delayMs = parseRetryDelayMs(errText);
  const nextUntil = Date.now() + delayMs;
  if (nextUntil > llmCooldownUntilMs) {
    llmCooldownUntilMs = nextUntil;
    console.warn(`[llm] Rate-limited (429); using deterministic fallback for ${Math.ceil(delayMs / 1000)}s`);
  }
}

async function callLlm(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 240,
  timeoutMs = 8000,
): Promise<string | null> {
  const provider = config.llmProvider;
  const apiKey = config.llmApiKey;
  if (!apiKey || provider === 'fallback') return null;
  if (Date.now() < llmCooldownUntilMs) return null;

  try {
    if (provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey });
      const model = config.llmModel || 'gemini-3.5-flash-lite';
      const response = await ai.models.generateContent({
        model,
        contents: `${systemPrompt}\n\n${userPrompt}`,
        config: {
          maxOutputTokens: maxTokens,
          temperature: 0.2,
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
      return response.text?.trim() || null;
    }

    const endpoint =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
    const defaultModel =
      provider === 'groq' ? 'llama-3.1-8b-instant' : 'google/gemini-2.0-flash-001';

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: config.llmModel || defaultModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 429) {
      handleRateLimit(await res.text().catch(() => ''));
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = typeof err === 'object' && err !== null ? (err as { status?: number }).status : undefined;
    if (status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      handleRateLimit(msg);
      return null;
    }
    console.warn('[llm] call failed, falling back to deterministic mode:', msg);
    return null;
  }
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const localCheck = checkDeterministicModeration(text);
  if (!localCheck.allowed) return localCheck;

  if (config.llmApiKey && config.llmProvider !== 'fallback') {
    const verdict = await callLlm(
      'You are a strict live sports chat moderator. Reply ONLY with JSON: {"allowed":true} or {"allowed":false,"reason":"short reason"}. Block hate speech, slurs, harassment, threats, sexual abuse, or severe toxicity. Allow normal cricket banter like "great wicket!", "oh no dropped!", "what a six!".',
      `Message: ${JSON.stringify(text)}`,
      80,
    );
    if (verdict) {
      try {
        const jsonMatch = verdict.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as { allowed?: boolean; reason?: string };
          if (parsed.allowed === false) {
            return {
              allowed: false,
              reason: parsed.reason || 'Message flagged as abusive or toxic.',
            };
          }
        }
      } catch {
        // Fallback to local verdict
      }
    }
  }

  return { allowed: true };
}

export async function generateBallCommentary(ball: BallEvent): Promise<string> {
  const fallback = buildDeterministicCommentary(ball);
  if (!config.llmApiKey || config.llmProvider === 'fallback') {
    return fallback;
  }

  const prompt = JSON.stringify({
    over: `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`,
    bowler: ball.bowler,
    batter: ball.batter,
    runs: ball.runs,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    ...(ball.wicketType === 'run_out' ? { credit: 'fielding only — do NOT credit bowler with the wicket' } : {}),
    score: `${ball.scoreboard.battingTeam} ${ball.scoreboard.runs}/${ball.scoreboard.wickets}`,
  });

  const out = await callLlm(
    'Write exactly 1 punchy cricket broadcast commentary sentence (max 22 words) strictly from the JSON facts. For run_out, credit the fielding, never the bowler. Never invent player stats or facts not in the JSON.',
    prompt,
    70,
  );
  return out ? out.replace(/\n+/g, ' ').trim() : fallback;
}

export function buildDeterministicCommentary(ball: BallEvent): string {
  const tag = `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`;
  if (ball.wicket) {
    const dismissed = ball.dismissedBatter ?? ball.batter;
    if (ball.wicketType === 'run_out') {
      return `${tag} WICKET! Sharp fielding — ${dismissed} is run out by a direct hit, caught short of the crease!`;
    }
    const how =
      ball.wicketType === 'bowled'
        ? 'clean bowled! Timber!'
        : ball.wicketType === 'caught'
          ? 'edged and taken cleanly!'
          : ball.wicketType === 'lbw'
            ? 'trapped plumb in front, up goes the finger!'
            : 'beaten in flight and stumped in a flash!';
    return `${tag} WICKET! ${ball.bowler} strikes — ${dismissed} is ${how}`;
  }
  if (ball.extraType === 'wide') {
    return `${tag} Wide called! ${ball.bowler} strays down the leg side, ${ball.extraRuns} extra run${ball.extraRuns > 1 ? 's' : ''}.`;
  }
  if (ball.extraType === 'no_ball') {
    return `${tag} No-ball for overstepping! ${ball.totalBallRuns} run${ball.totalBallRuns !== 1 ? 's' : ''} added and a free hit coming up.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    const kind = ball.extraType === 'bye' ? 'byes' : 'leg byes';
    return `${tag} ${ball.bowler} to ${ball.batter}, beaten past the bat and they steal ${ball.extraRuns} ${kind}.`;
  }
  if (ball.runs === 6) {
    return `${tag} MAXIMUM! ${ball.batter} launches ${ball.bowler} deep into the stands for a towering six!`;
  }
  if (ball.runs === 4) {
    return `${tag} FOUR! ${ball.batter} threads the gap with crisp timing off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `${tag} Dot ball. ${ball.bowler} hits a tight length and ${ball.batter} defends solidly.`;
  }
  return `${tag} ${ball.batter} works ${ball.bowler} into the gap for ${ball.runs} run${ball.runs > 1 ? 's' : ''}.`;
}

export async function generateInningsSummary(innings: InningsFacts): Promise<string[]> {
  const deterministic = buildDeterministicInningsSummary(innings);
  if (!config.llmApiKey || config.llmProvider === 'fallback') {
    return deterministic;
  }

  const topBat = [...innings.battingCard].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...innings.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const factPayload = {
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    total: `${innings.runs}/${innings.wickets}`,
    overs: innings.overs,
    runRate: innings.runRate,
    topBatter: topBat ? `${topBat.name} ${topBat.runs}(${topBat.balls})` : null,
    topBowler: topBowl ? `${topBowl.name} ${topBowl.wickets}/${topBowl.runs} (${topBowl.overs})` : null,
    extras: innings.extras.total,
    target: innings.target,
  };

  const out = await callLlm(
    'Return ONLY a JSON array of exactly 3 short bullet strings summarizing the cricket innings strictly from the provided JSON stats. No markdown, no invented numbers.',
    JSON.stringify(factPayload),
    180,
  );
  if (!out) return deterministic;

  try {
    const match = out.match(/\[[\s\S]*\]/);
    if (match) {
      const arr = JSON.parse(match[0]) as unknown[];
      const cleaned = arr.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 3);
      if (cleaned.length === 3) return cleaned;
    }
  } catch {
    // Fallback
  }
  return deterministic;
}

export function buildDeterministicInningsSummary(innings: InningsFacts): string[] {
  const topBat = [...innings.battingCard].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...innings.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];

  const h1 = `${innings.battingTeam} posted ${innings.runs}/${innings.wickets} in ${innings.overs} overs at ${innings.runRate} RPO${innings.target ? ` chasing ${innings.target}` : ''}.`;
  const h2 = topBat
    ? `${topBat.name} anchored the batting with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours}x4, ${topBat.sixes}x6).`
    : `No batter recorded an innings score.`;
  const h3 = topBowl
    ? `${topBowl.name} led ${innings.bowlingTeam}'s attack with ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (Econ ${topBowl.economy}).`
    : `${innings.bowlingTeam} conceded ${innings.extras.total} extras.`;

  return [h1, h2, h3];
}

export async function answerMatchQuestion(facts: MatchFacts, question: string): Promise<string> {
  const q = question.trim();
  if (!q) {
    return 'Please ask a question about the current match scorecard, batters, bowlers, overs, or toss.';
  }

  // Always check out-of-scope / unanswerable external info questions first so neither fallback nor LLM hallucinates
  const outOfScopeReason = detectOutOfScopeQuestion(facts, q);
  if (outOfScopeReason) {
    return outOfScopeReason;
  }

  if (config.llmApiKey && config.llmProvider !== 'fallback') {
    const out = await callLlm(
      `You are Krikbuzz AI Match Analyst. Answer the user's question using ONLY the exact numbers and facts in the provided MatchFacts JSON.
STRICT RULES:
1. NEVER invent, estimate, or extrapolate any number or fact not present in MatchFacts.
2. If the MatchFacts JSON does not contain the data needed to answer (such as player age, birth date, weather, pitch history, future match outcome, or players/teams not in this match), refuse clearly and state what data is unavailable.
3. Keep the answer concise (1-3 sentences) and cite exact figures from MatchFacts.`,
      `MatchFacts:\n${JSON.stringify(facts)}\n\nQuestion: ${q}`,
      220,
    );
    if (out) return out;
  }

  return answerFromMatchFactsDeterministic(facts, q);
}

function detectOutOfScopeQuestion(facts: MatchFacts, q: string): string | null {
  const lower = q.toLowerCase();
  if (/\b(age|old|born|birth|height|wife|salary|net worth|biography)\b/.test(lower)) {
    return 'I cannot answer that: player biographical data (such as age, birth date, or personal details) is not available in the match feed.';
  }
  if (/\b(weather|rain|temperature|humidity|forecast|pitch report|pitch history|stadium|venue|capacity|crowd)\b/.test(lower)) {
    return 'I cannot answer that: weather forecasts, pitch history, and venue telemetry are not included in the live match data.';
  }
  if (/\b(coach|captain|umpire|referee|ticket|tickets|ranking|rankings)\b/.test(lower)) {
    return 'I cannot answer that: team officials, umpires, and external tournament metadata are not recorded in the live match feed.';
  }
  if (/\b(who will win|predict who wins|going to win|win probability|future|next match|world cup|ipl|ashes)\b/.test(lower) && !facts.resultText) {
    return 'I cannot predict future outcomes or external tournaments: only recorded ball-by-ball facts from the current match are available.';
  }
  return null;
}

export function answerFromMatchFactsDeterministic(facts: MatchFacts, q: string): string {
  const lower = q.toLowerCase();
  const currentInn =
    facts.innings.find((i) => i.innings === facts.currentInnings) ??
    facts.innings[facts.innings.length - 1];

  if (!currentInn || (facts.innings.every((i) => i.legalBalls === 0 && i.runs === 0))) {
    if (/\btoss\b/.test(lower)) {
      return `${facts.tossWinner} won the toss and elected to ${facts.tossDecision}.`;
    }
    return `No deliveries have been bowled yet in ${facts.title}. ${facts.tossWinner} won the toss and chose to ${facts.tossDecision}.`;
  }

  if (/\btoss\b/.test(lower)) {
    return `${facts.tossWinner} won the toss and elected to ${facts.tossDecision}.`;
  }

  if (/\b(top scorer|highest scorer|highest run|top run|run scorer|most runs|leading run)\b/.test(lower)) {
    if (!facts.topScorer) return 'No batter has scored runs yet in this match.';
    return `The top scorer in the match is ${facts.topScorer.name} (${facts.topScorer.team}) with ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls.`;
  }

  if (/\b(top wicket|most wickets|leading wicket|highest wicket|wicket.?taker|best bowler)\b/.test(lower)) {
    if (!facts.topWicketTaker || facts.topWicketTaker.wickets === 0) {
      return 'No wickets have fallen yet in the match.';
    }
    return `The top wicket-taker is ${facts.topWicketTaker.name} (${facts.topWicketTaker.team}) with ${facts.topWicketTaker.wickets} wicket${facts.topWicketTaker.wickets > 1 ? 's' : ''} for ${facts.topWicketTaker.runs} runs (economy ${facts.topWicketTaker.economy}).`;
  }

  if (/\b(sixes|fours|boundaries)\b/.test(lower)) {
    const allBatters = facts.innings.flatMap((i) => i.battingCard);
    const totalFours = allBatters.reduce((sum, b) => sum + b.fours, 0);
    const totalSixes = allBatters.reduce((sum, b) => sum + b.sixes, 0);
    return `So far in the match there have been ${totalFours} four${totalFours !== 1 ? 's' : ''} and ${totalSixes} six${totalSixes !== 1 ? 'es' : ''}.`;
  }

  if (/\b(who is batting|current batter|batters|at the crease|on strike)\b/.test(lower)) {
    const active = currentInn.battingCard.filter((b) => !b.out);
    if (active.length === 0) {
      return `No batters are currently at the crease for ${currentInn.battingTeam}.`;
    }
    return `Currently batting for ${currentInn.battingTeam}: ${active.map((b) => `${b.name} ${b.runs}(${b.balls})`).join(' and ')}.`;
  }

  if (/\b(who is bowling|current bowler)\b/.test(lower)) {
    const last = facts.last6Balls[facts.last6Balls.length - 1];
    if (!last) return 'No deliveries have been bowled yet.';
    const bowler = currentInn.bowlingCard.find((bw) => bw.name === last.bowler);
    return bowler
      ? `Current bowler: ${bowler.name} (${bowler.overs} overs, ${bowler.runs} runs, ${bowler.wickets} wicket${bowler.wickets !== 1 ? 's' : ''}, Econ ${bowler.economy}).`
      : `Current bowler: ${last.bowler}.`;
  }

  if (/\b(who won|match result|result)\b/.test(lower)) {
    if (facts.resultText) return facts.resultText;
    return `The match is still in progress (${currentInn.battingTeam} ${currentInn.runs}/${currentInn.wickets} in ${currentInn.overs} overs).`;
  }

  if (/\b(best economy|most economical|lowest economy)\b/.test(lower)) {
    const allBowlers = facts.innings.flatMap((i) =>
      i.bowlingCard.filter((b) => b.legalBalls > 0).map((b) => ({ ...b, team: i.bowlingTeam })),
    );
    if (allBowlers.length === 0) return 'No bowlers have completed a legal delivery yet.';
    const best = [...allBowlers].sort((a, b) => Number(a.economy) - Number(b.economy))[0];
    return `Best economy belongs to ${best.name} (${best.team}) at ${best.economy} RPO (${best.wickets}/${best.runs} in ${best.overs} overs).`;
  }

  if (/\b(last over|previous over|recent over)\b/.test(lower)) {
    const overs = currentInn.overRuns;
    if (overs.length === 0) return 'No overs have been started yet in the current innings.';
    const targetOver = overs.length >= 2 ? overs[overs.length - 2] : overs[overs.length - 1];
    return `Over ${targetOver.over} in innings ${currentInn.innings} yielded ${targetOver.runs} run${targetOver.runs !== 1 ? 's' : ''} and ${targetOver.wickets} wicket${targetOver.wickets !== 1 ? 's' : ''}.`;
  }

  if (/\b(last 6|recent balls|last six)\b/.test(lower)) {
    const balls = facts.last6Balls.map((b) => `${b.over}.${b.ballInOver}: ${b.wicket ? 'W' : b.runs + b.extraRuns}`).join(', ');
    return `Last ${facts.last6Balls.length} balls: ${balls}.`;
  }

  if (/\b(partnership)\b/.test(lower)) {
    const p = currentInn.currentPartnership;
    return `The current partnership is ${p.runs} run${p.runs !== 1 ? 's' : ''} off ${p.balls} ball${p.balls !== 1 ? 's' : ''}${p.batters.length ? ` (${p.batters.join(' & ')})` : ''}.`;
  }

  if (/\b(extras|wides|no.?balls|byes)\b/.test(lower)) {
    const ex = currentInn.extras;
    return `${currentInn.battingTeam} innings ${currentInn.innings} extras: ${ex.total} total (${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, ${ex.legByes} leg byes).`;
  }

  if (/\b(fall of wickets|fow|wickets fell)\b/.test(lower)) {
    if (currentInn.fallOfWickets.length === 0) return `No wickets have fallen in ${currentInn.battingTeam}'s innings yet.`;
    const fowText = currentInn.fallOfWickets.map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`).join('; ');
    return `Fall of wickets (${currentInn.battingTeam}): ${fowText}.`;
  }

  if (/\b(score|run rate|crr|rrr|target|overs|status)\b/.test(lower)) {
    const targetInfo = currentInn.target ? ` Target: ${currentInn.target} (RRR ${currentInn.requiredRunRate}).` : '';
    return `${currentInn.battingTeam} are ${currentInn.runs}/${currentInn.wickets} in ${currentInn.overs} overs (CRR ${currentInn.runRate}).${targetInfo}`;
  }

  // Check if question mentions a specific batter or bowler name
  for (const inn of facts.innings) {
    for (const b of inn.battingCard) {
      const last = b.name.toLowerCase().split(' ').pop() ?? '';
      if (lower.includes(b.name.toLowerCase()) || (last.length > 2 && lower.includes(last))) {
        return `${b.name} (${inn.battingTeam}) has scored ${b.runs} runs off ${b.balls} balls (${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate}) — ${b.out ? b.dismissal : 'not out'}.`;
      }
    }
    for (const bw of inn.bowlingCard) {
      const last = bw.name.toLowerCase().split(' ').pop() ?? '';
      if (lower.includes(bw.name.toLowerCase()) || (last.length > 2 && lower.includes(last))) {
        return `${bw.name} (${inn.bowlingTeam}) bowling figures: ${bw.overs} overs, ${bw.runs} runs, ${bw.wickets} wicket${bw.wickets !== 1 ? 's' : ''}, economy ${bw.economy}.`;
      }
    }
  }

  // General summary fallback or out-of-data check
  if (lower.includes('score') || lower.includes('summary') || lower.includes('match')) {
    return `${facts.title}: ${currentInn.battingTeam} ${currentInn.runs}/${currentInn.wickets} (${currentInn.overs} ov, CRR ${currentInn.runRate}). ${facts.topScorer ? `Top scorer: ${facts.topScorer.name} ${facts.topScorer.runs}(${facts.topScorer.balls}).` : ''}`;
  }

  return `Only live match statistics from ${facts.title} are available (${currentInn.battingTeam} ${currentInn.runs}/${currentInn.wickets} in ${currentInn.overs} overs). The requested detail is not present in the match facts.`;
}
