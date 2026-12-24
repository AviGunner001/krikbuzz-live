import type { DbAdapter } from './db.js';
import type { PubSubAdapter } from './pubsub.js';
import {
  AUSTRALIA_BOWLERS,
  AUSTRALIA_SQUAD,
  INDIA_BOWLERS,
  INDIA_SQUAD,
  buildScoreboardSnapshot,
  computeMatchFacts,
  getTeamsForInnings,
  isLegalDelivery,
  type MatchMeta,
} from './cricket.js';
import {
  buildDeterministicCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from './llm.js';
import { getLeaderboard, resolvePredictionsForOver } from './predictions.js';
import type { BallEvent, ExtraType, WicketType } from './types.js';

export type ForcedDeliveryType = 'wicket' | 'six' | 'four' | 'wide' | 'no_ball' | 'dot' | 'single';

export async function getMatchMeta(db: DbAdapter, matchId: string): Promise<MatchMeta | null> {
  const res = await db.query<{
    id: string;
    title: string;
    team_home: string;
    team_away: string;
    team_home_short: string;
    team_away_short: string;
    toss_winner: string;
    toss_decision: string;
    overs_per_innings: number;
    status: string;
    current_innings: number;
    current_cycle: number;
  }>(
    `SELECT id, title, team_home, team_away, team_home_short, team_away_short,
            toss_winner, toss_decision, overs_per_innings, status, current_innings, current_cycle
     FROM matches WHERE id = $1`,
    [matchId],
  );
  if (res.rowCount === 0) return null;
  const r = res.rows[0];
  return {
    id: r.id,
    title: r.title,
    teamHome: r.team_home,
    teamAway: r.team_away,
    teamHomeShort: r.team_home_short,
    teamAwayShort: r.team_away_short,
    tossWinner: r.toss_winner,
    tossDecision: r.toss_decision,
    oversPerInnings: r.overs_per_innings,
    status: r.status,
    currentInnings: r.current_innings,
    currentCycle: r.current_cycle,
  };
}

export async function getCycleBalls(
  db: DbAdapter,
  matchId: string,
  cycle: number,
): Promise<BallEvent[]> {
  const res = await db.query<{
    id: number;
    match_id: string;
    seq: number;
    cycle: number;
    innings: number;
    over: number;
    ball_in_over: number;
    legal_ball: boolean;
    runs: number;
    total_ball_runs: number;
    extra_type: ExtraType;
    extra_runs: number;
    wicket: boolean;
    wicket_type: WicketType;
    dismissed_batter: string | null;
    batter: string;
    non_striker: string;
    bowler: string;
    commentary: string;
    scoreboard_json: BallEvent['scoreboard'];
    created_at: string;
  }>(
    `SELECT id, match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
            runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
            dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json, created_at
     FROM balls
     WHERE match_id = $1 AND cycle = $2
     ORDER BY seq ASC`,
    [matchId, cycle],
  );

  return res.rows.map((r) => ({
    id: r.id,
    matchId: r.match_id,
    seq: r.seq,
    cycle: r.cycle,
    innings: r.innings,
    over: r.over,
    ballInOver: r.ball_in_over,
    legalBall: r.legal_ball,
    runs: r.runs,
    totalBallRuns: r.total_ball_runs,
    extraType: r.extra_type,
    extraRuns: r.extra_runs,
    wicket: r.wicket,
    wicketType: r.wicket_type,
    dismissedBatter: r.dismissed_batter,
    batter: r.batter,
    nonStriker: r.non_striker,
    bowler: r.bowler,
    commentary: r.commentary,
    scoreboard:
      typeof r.scoreboard_json === 'string'
        ? JSON.parse(r.scoreboard_json)
        : r.scoreboard_json,
    createdAt: String(r.created_at),
  }));
}

interface CreaseState {
  striker: string;
  nonStriker: string;
  nextBatterIdx: number;
  bowler: string;
  lastOverBowler: string | null;
}

function getSquadsForInnings(meta: MatchMeta, innings: number): {
  battingSquad: string[];
  bowlingSquad: string[];
} {
  const { battingTeam } = getTeamsForInnings(meta, innings);
  if (battingTeam === meta.teamHome) {
    return { battingSquad: INDIA_SQUAD, bowlingSquad: AUSTRALIA_BOWLERS };
  }
  return { battingSquad: AUSTRALIA_SQUAD, bowlingSquad: INDIA_BOWLERS };
}

function deriveCreaseState(meta: MatchMeta, innings: number, innBalls: BallEvent[]): CreaseState {
  const { battingSquad, bowlingSquad } = getSquadsForInnings(meta, innings);
  if (innBalls.length === 0) {
    return {
      striker: battingSquad[0],
      nonStriker: battingSquad[1],
      nextBatterIdx: 2,
      bowler: bowlingSquad[0],
      lastOverBowler: null,
    };
  }

  let striker = battingSquad[0];
  let nonStriker = battingSquad[1];
  const usedBatters = new Set<string>([striker, nonStriker]);
  let legalCount = 0;
  let lastBowler = bowlingSquad[0];

  for (const b of innBalls) {
    striker = b.batter;
    nonStriker = b.nonStriker;
    usedBatters.add(striker);
    usedBatters.add(nonStriker);
    lastBowler = b.bowler;
    if (b.legalBall) legalCount += 1;

    if (b.wicket) {
      const nextBat = battingSquad.find((p) => !usedBatters.has(p));
      if (nextBat) {
        usedBatters.add(nextBat);
        if (b.dismissedBatter === nonStriker) {
          nonStriker = nextBat;
        } else {
          striker = nextBat;
        }
      }
    } else {
      const ran =
        b.runs +
        (b.extraType === 'bye' || b.extraType === 'leg_bye'
          ? b.extraRuns
          : b.extraType === 'wide'
            ? Math.max(0, b.extraRuns - 1)
            : 0);
      if (ran % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }

    if (b.legalBall && legalCount % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const overJustEnded = innBalls[innBalls.length - 1].legalBall && legalCount % 6 === 0;
  let nextBowler = lastBowler;
  let lastOverBowler: string | null = null;

  if (overJustEnded) {
    lastOverBowler = lastBowler;
    const prevIdx = bowlingSquad.indexOf(lastBowler);
    nextBowler = bowlingSquad[(prevIdx + 1) % bowlingSquad.length];
    if (nextBowler === lastBowler) {
      nextBowler = bowlingSquad[(prevIdx + 2) % bowlingSquad.length];
    }
  }

  return {
    striker,
    nonStriker,
    nextBatterIdx: usedBatters.size,
    bowler: nextBowler,
    lastOverBowler,
  };
}

function sampleDelivery(forced?: ForcedDeliveryType): {
  runs: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket: boolean;
  wicketType: WicketType;
} {
  if (forced === 'wicket') {
    const types: WicketType[] = ['bowled', 'caught', 'lbw', 'caught', 'run_out'];
    const wicketType = types[Math.floor(Math.random() * types.length)];
    return { runs: 0, extraType: 'none', extraRuns: 0, wicket: true, wicketType };
  }
  if (forced === 'six') return { runs: 6, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (forced === 'four') return { runs: 4, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (forced === 'wide') return { runs: 0, extraType: 'wide', extraRuns: 1, wicket: false, wicketType: null };
  if (forced === 'no_ball') return { runs: 1, extraType: 'no_ball', extraRuns: 1, wicket: false, wicketType: null };
  if (forced === 'dot') return { runs: 0, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (forced === 'single') return { runs: 1, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };

  const roll = Math.random();
  if (roll < 0.25) return { runs: 0, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (roll < 0.54) return { runs: 1, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (roll < 0.65) return { runs: 2, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (roll < 0.78) return { runs: 4, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (roll < 0.86) return { runs: 6, extraType: 'none', extraRuns: 0, wicket: false, wicketType: null };
  if (roll < 0.90) return { runs: 0, extraType: 'wide', extraRuns: 1, wicket: false, wicketType: null };
  if (roll < 0.93) return { runs: 1, extraType: 'no_ball', extraRuns: 1, wicket: false, wicketType: null };
  if (roll < 0.95) return { runs: 0, extraType: 'leg_bye', extraRuns: 1, wicket: false, wicketType: null };

  const wTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'caught', 'stumped', 'run_out'];
  return {
    runs: 0,
    extraType: 'none',
    extraRuns: 0,
    wicket: true,
    wicketType: wTypes[Math.floor(Math.random() * wTypes.length)],
  };
}

export class MatchSimulator {
  private db: DbAdapter;
  private pubSub: PubSubAdapter;
  private matchId: string;
  private intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private paused = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(db: DbAdapter, pubSub: PubSubAdapter, matchId = 'demo', intervalMs = 2500) {
    this.db = db;
    this.pubSub = pubSub;
    this.matchId = matchId;
    this.intervalMs = intervalMs;
  }

  start(): void {
    if (this.timer) return;
    this.scheduleLoop();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  setIntervalMs(ms: number): void {
    this.intervalMs = Math.max(250, Math.min(30_000, ms));
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  getStatus() {
    return {
      running: this.timer !== null,
      paused: this.paused,
      intervalMs: this.intervalMs,
    };
  }

  private scheduleLoop(): void {
    this.timer = setTimeout(async () => {
      try {
        if (!this.paused) {
          await this.bowlNextBall();
        }
      } catch (err) {
        console.error('[simulator] tick error:', err);
      } finally {
        if (this.timer !== null) {
          this.scheduleLoop();
        }
      }
    }, this.intervalMs);
  }

  async bowlNextBall(forced?: ForcedDeliveryType): Promise<BallEvent | null> {
    const task = this.queue.then(() => this.executeBall(forced));
    this.queue = task.catch(() => {});
    return task;
  }

  private async executeBall(forced?: ForcedDeliveryType): Promise<BallEvent | null> {
    const meta = await getMatchMeta(this.db, this.matchId);
    if (!meta) return null;

    // If previous match cycle completed, start a clean new cycle while keeping seq monotonic
    if (meta.status === 'completed') {
      const nextCycle = meta.currentCycle + 1;
      await this.db.query(
        `UPDATE matches SET current_cycle = $1, current_innings = 1, status = 'live' WHERE id = $2`,
        [nextCycle, this.matchId],
      );
      meta.currentCycle = nextCycle;
      meta.currentInnings = 1;
      meta.status = 'live';
    }

    const cycleBalls = await getCycleBalls(this.db, this.matchId, meta.currentCycle);
    const innBalls = cycleBalls.filter((b) => b.innings === meta.currentInnings);
    const crease = deriveCreaseState(meta, meta.currentInnings, innBalls);

    const legalBallsBefore = innBalls.filter((b) => b.legalBall).length;
    const outcome = sampleDelivery(forced);
    const legalBall = isLegalDelivery(outcome.extraType);
    const over = Math.floor(legalBallsBefore / 6) + 1;
    const ballInOver = legalBall ? (legalBallsBefore % 6) + 1 : (legalBallsBefore % 6);

    const totalBallRuns = outcome.runs + outcome.extraRuns;
    const dismissedBatter = outcome.wicket ? crease.striker : null;

    // Allocate seq inside transaction & persist ball
    const persistedBall = await this.db.withTransaction(async (tx) => {
      const seqRes = await tx.query<{ next_seq: number }>(
        `UPDATE matches SET next_seq = next_seq + 1 WHERE id = $1 RETURNING next_seq - 1 AS next_seq`,
        [this.matchId],
      );
      const seq = seqRes.rows[0].next_seq;

      const draftBall: BallEvent = {
        matchId: this.matchId,
        seq,
        cycle: meta.currentCycle,
        innings: meta.currentInnings,
        over,
        ballInOver,
        legalBall,
        runs: outcome.runs,
        totalBallRuns,
        extraType: outcome.extraType,
        extraRuns: outcome.extraRuns,
        wicket: outcome.wicket,
        wicketType: outcome.wicketType,
        dismissedBatter,
        batter: crease.striker,
        nonStriker: crease.nonStriker,
        bowler: crease.bowler,
        commentary: '',
        scoreboard: {} as BallEvent['scoreboard'],
        createdAt: new Date().toISOString(),
      };

      const allAfter = [...cycleBalls, draftBall];
      const factsAfter = computeMatchFacts(meta, allAfter);
      const innAfter = factsAfter.innings.find((i) => i.innings === meta.currentInnings)!;

      // Determine post-ball striker/non-striker for scoreboard display
      const { battingSquad } = getSquadsForInnings(meta, meta.currentInnings);
      let nextStriker = crease.striker;
      let nextNonStriker = crease.nonStriker;
      if (outcome.wicket && innAfter.wickets < 10) {
        const used = new Set(innAfter.battingCard.map((b) => b.name));
        const incoming = battingSquad.find((p) => !used.has(p));
        if (incoming) nextStriker = incoming;
      } else {
        const ran =
          outcome.runs +
          (outcome.extraType === 'bye' || outcome.extraType === 'leg_bye'
            ? outcome.extraRuns
            : outcome.extraType === 'wide'
              ? Math.max(0, outcome.extraRuns - 1)
              : 0);
        if (ran % 2 === 1) {
          [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
        }
      }
      if (legalBall && innAfter.legalBalls % 6 === 0) {
        [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      }

      const inningsEnded =
        innAfter.wickets >= 10 ||
        innAfter.legalBalls >= meta.oversPerInnings * 6 ||
        (meta.currentInnings === 2 && innAfter.target !== null && innAfter.runs >= innAfter.target);

      const metaForSnapshot: MatchMeta = {
        ...meta,
        status: inningsEnded && meta.currentInnings === 2 ? 'completed' : meta.status,
      };

      const scoreboard = buildScoreboardSnapshot(
        metaForSnapshot,
        factsAfter,
        allAfter,
        nextStriker,
        nextNonStriker,
        crease.bowler,
      );

      draftBall.scoreboard = scoreboard;
      draftBall.commentary = buildDeterministicCommentary(draftBall);

      const insRes = await tx.query<{ id: number; created_at: string }>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
           runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
           dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13,
           $14, $15, $16, $17, $18, $19::jsonb
         )
         RETURNING id, created_at`,
        [
          draftBall.matchId,
          draftBall.seq,
          draftBall.cycle,
          draftBall.innings,
          draftBall.over,
          draftBall.ballInOver,
          draftBall.legalBall,
          draftBall.runs,
          draftBall.totalBallRuns,
          draftBall.extraType,
          draftBall.extraRuns,
          draftBall.wicket,
          draftBall.wicketType,
          draftBall.dismissedBatter,
          draftBall.batter,
          draftBall.nonStriker,
          draftBall.bowler,
          draftBall.commentary,
          JSON.stringify(draftBall.scoreboard),
        ],
      );

      draftBall.id = insRes.rows[0].id;
      draftBall.createdAt = String(insRes.rows[0].created_at);
      return { ball: draftBall, factsAfter, innAfter, inningsEnded };
    });

    const { ball, innAfter, inningsEnded } = persistedBall;

    // 1. Broadcast ball immediately over Pub/Sub -> WS
    await this.pubSub.publish(this.matchId, {
      type: 'ball',
      seq: ball.seq,
      emittedAt: Date.now(),
      ball,
    });

    // 2. Broadcast wicket alert if wicket fell
    if (ball.wicket) {
      await this.pubSub.publish(this.matchId, {
        type: 'wicket_alert',
        seq: ball.seq,
        matchId: this.matchId,
        batter: ball.dismissedBatter ?? ball.batter,
        bowler: ball.bowler,
        wicketType: ball.wicketType,
        score: `${ball.scoreboard.battingTeam} ${ball.scoreboard.runs}/${ball.scoreboard.wickets}`,
        overs: ball.scoreboard.overs,
      });
    }

    // 3. Non-blocking async AI commentary update (M6a)
    void (async () => {
      try {
        const aiLine = await generateBallCommentary(ball);
        if (aiLine) {
          await this.db.query(`UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3`, [
            aiLine,
            this.matchId,
            ball.seq,
          ]);
          await this.pubSub.publish(this.matchId, {
            type: 'commentary',
            seq: ball.seq,
            matchId: this.matchId,
            commentary: aiLine,
          });
        }
      } catch {
        // Non-blocking best-effort commentary enhancement
      }
    })();

    // 4. Resolve predictions when the 6th legal ball of an over completes (or innings ends early)
    const overCompleted = ball.legalBall && innAfter.legalBalls % 6 === 0;
    if (overCompleted || inningsEnded) {
      const { actualRuns } = await resolvePredictionsForOver(
        this.db,
        this.matchId,
        meta.currentCycle,
        ball.innings,
        ball.over,
      );
      const leaderboard = await getLeaderboard(this.db, this.matchId);
      await this.pubSub.publish(this.matchId, {
        type: 'leaderboard',
        matchId: this.matchId,
        leaderboard,
        resolvedOver: {
          innings: ball.innings,
          over: ball.over,
          actualRuns,
        },
      });
    }

    // 5. Handle innings / match end + AI innings summary (G2)
    if (inningsEnded) {
      const highlights = await generateInningsSummary(innAfter);
      const summaryRes = await this.db.query<{ created_at: string }>(
        `INSERT INTO innings_summaries (
           match_id, cycle, innings, batting_team, total_runs, wickets, overs, highlights_json
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         ON CONFLICT (match_id, cycle, innings) DO UPDATE SET highlights_json = EXCLUDED.highlights_json
         RETURNING created_at`,
        [
          this.matchId,
          meta.currentCycle,
          innAfter.innings,
          innAfter.battingTeam,
          innAfter.runs,
          innAfter.wickets,
          innAfter.overs,
          JSON.stringify(highlights),
        ],
      );

      await this.pubSub.publish(this.matchId, {
        type: 'innings_summary',
        matchId: this.matchId,
        summary: {
          matchId: this.matchId,
          cycle: meta.currentCycle,
          innings: innAfter.innings,
          battingTeam: innAfter.battingTeam,
          totalRuns: innAfter.runs,
          wickets: innAfter.wickets,
          overs: innAfter.overs,
          highlights,
          createdAt: String(summaryRes.rows[0]?.created_at ?? new Date().toISOString()),
        },
      });

      if (meta.currentInnings === 1) {
        await this.db.query(`UPDATE matches SET current_innings = 2 WHERE id = $1`, [this.matchId]);
      } else {
        await this.db.query(`UPDATE matches SET status = 'completed' WHERE id = $1`, [this.matchId]);
      }
    }

    return ball;
  }
}
