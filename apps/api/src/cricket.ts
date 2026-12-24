import type {
  BallEvent,
  BallLabel,
  BatterStat,
  BowlerStat,
  ExtraType,
  FallOfWicket,
  InningsFacts,
  MatchFacts,
  PredictionBucket,
  ScoreboardSnapshot,
} from './types.js';

export interface MatchMeta {
  id: string;
  title: string;
  teamHome: string;
  teamAway: string;
  teamHomeShort: string;
  teamAwayShort: string;
  tossWinner: string;
  tossDecision: string;
  oversPerInnings: number;
  status: string;
  currentInnings: number;
  currentCycle: number;
}

export const INDIA_SQUAD = [
  'Rohit Sharma',
  'Yashasvi Jaiswal',
  'Virat Kohli',
  'Suryakumar Yadav',
  'Rishabh Pant',
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Kuldeep Yadav',
  'Jasprit Bumrah',
  'Arshdeep Singh',
];

export const INDIA_BOWLERS = [
  'Jasprit Bumrah',
  'Arshdeep Singh',
  'Hardik Pandya',
  'Axar Patel',
  'Kuldeep Yadav',
];

export const AUSTRALIA_SQUAD = [
  'Travis Head',
  'Mitchell Marsh',
  'Steve Smith',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Tim David',
  'Josh Inglis',
  'Pat Cummins',
  'Mitchell Starc',
  'Adam Zampa',
  'Josh Hazlewood',
];

export const AUSTRALIA_BOWLERS = [
  'Mitchell Starc',
  'Pat Cummins',
  'Josh Hazlewood',
  'Adam Zampa',
  'Glenn Maxwell',
];

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'wide' && extraType !== 'no_ball';
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calcRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return (runs / (legalBalls / 6)).toFixed(2);
}

export function calcRequiredRunRate(
  target: number,
  currentRuns: number,
  legalBalls: number,
  oversPerInnings: number,
): string | null {
  const needed = Math.max(0, target - currentRuns);
  if (needed === 0) return '0.00';
  const remainingBalls = oversPerInnings * 6 - legalBalls;
  if (remainingBalls <= 0) return null;
  return (needed / (remainingBalls / 6)).toFixed(2);
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(
  actualRuns: number,
  predicted: PredictionBucket,
): { points: number; outcome: 'exact' | 'adjacent' | 'miss' } {
  const order: PredictionBucket[] = ['0-5', '6-10', '11+'];
  const actualBucket = getBucketForRuns(actualRuns);
  const diff = Math.abs(order.indexOf(actualBucket) - order.indexOf(predicted));
  if (diff === 0) return { points: 10, outcome: 'exact' };
  if (diff === 1) return { points: 3, outcome: 'adjacent' };
  return { points: 0, outcome: 'miss' };
}

export function makeBallLabel(ball: {
  seq: number;
  runs: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket: boolean;
}): BallLabel {
  let label = String(ball.runs);
  if (ball.wicket) {
    label = 'W';
  } else if (ball.extraType === 'wide') {
    label = ball.extraRuns > 1 ? `${ball.extraRuns}Wd` : 'Wd';
  } else if (ball.extraType === 'no_ball') {
    label = ball.runs > 0 ? `${ball.runs}+Nb` : 'Nb';
  } else if (ball.extraType === 'bye') {
    label = `${ball.extraRuns}B`;
  } else if (ball.extraType === 'leg_bye') {
    label = `${ball.extraRuns}Lb`;
  }

  return {
    seq: ball.seq,
    label,
    runs: ball.runs + ball.extraRuns,
    wicket: ball.wicket,
    extraType: ball.extraType,
    boundary: ball.extraType === 'none' && (ball.runs === 4 || ball.runs === 6) ? ball.runs : 0,
  };
}

export function getTeamsForInnings(meta: MatchMeta, innings: number): { battingTeam: string; bowlingTeam: string } {
  const homeBatsFirst =
    (meta.tossWinner === meta.teamHome && meta.tossDecision === 'bat') ||
    (meta.tossWinner === meta.teamAway && meta.tossDecision === 'bowl');

  if (innings === 1) {
    return homeBatsFirst
      ? { battingTeam: meta.teamHome, bowlingTeam: meta.teamAway }
      : { battingTeam: meta.teamAway, bowlingTeam: meta.teamHome };
  }
  return homeBatsFirst
    ? { battingTeam: meta.teamAway, bowlingTeam: meta.teamHome }
    : { battingTeam: meta.teamHome, bowlingTeam: meta.teamAway };
}

function buildInningsFacts(
  meta: MatchMeta,
  inningsNumber: number,
  balls: BallEvent[],
  target: number | null,
): InningsFacts {
  const { battingTeam, bowlingTeam } = getTeamsForInnings(meta, inningsNumber);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const battersMap = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; out: boolean; dismissal: string }
  >();
  const bowlersMap = new Map<
    string,
    { legalBalls: number; runs: number; wickets: number; overRunsTracker: Map<number, number> }
  >();
  const overMap = new Map<number, { runs: number; wickets: number }>();
  const fallOfWickets: FallOfWicket[] = [];

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let activeBatters: string[] = [];

  const ensureBatter = (name: string) => {
    let b = battersMap.get(name);
    if (!b) {
      b = { runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: 'not out' };
      battersMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string) => {
    let bw = bowlersMap.get(name);
    if (!bw) {
      bw = { legalBalls: 0, runs: 0, wickets: 0, overRunsTracker: new Map() };
      bowlersMap.set(name, bw);
    }
    return bw;
  };

  for (const ball of balls) {
    const ballRunsTotal = ball.runs + ball.extraRuns;
    totalRuns += ballRunsTotal;

    const overEntry = overMap.get(ball.over) ?? { runs: 0, wickets: 0 };
    overEntry.runs += ballRunsTotal;
    if (ball.wicket) overEntry.wickets += 1;
    overMap.set(ball.over, overEntry);

    if (ball.legalBall) legalBalls += 1;

    if (ball.extraType === 'wide') {
      extras.wides += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'no_ball') {
      extras.noBalls += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'bye') {
      extras.byes += ball.extraRuns;
      extras.total += ball.extraRuns;
    } else if (ball.extraType === 'leg_bye') {
      extras.legByes += ball.extraRuns;
      extras.total += ball.extraRuns;
    }

    const striker = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    activeBatters = [ball.batter, ball.nonStriker];

    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }
    if (ball.extraType === 'none' || ball.extraType === 'no_ball') {
      striker.runs += ball.runs;
      if (ball.runs === 4) striker.fours += 1;
      if (ball.runs === 6) striker.sixes += 1;
    }

    const bowler = ensureBowler(ball.bowler);
    if (ball.legalBall) bowler.legalBalls += 1;
    // Bowler concedes batter runs + wides + no_balls (byes/leg_byes are excluded)
    const bowlerConceded =
      ball.runs +
      (ball.extraType === 'wide' || ball.extraType === 'no_ball' ? ball.extraRuns : 0);
    bowler.runs += bowlerConceded;
    bowler.overRunsTracker.set(
      ball.over,
      (bowler.overRunsTracker.get(ball.over) ?? 0) + bowlerConceded,
    );

    partnershipRuns += ballRunsTotal;
    if (ball.extraType !== 'wide') partnershipBalls += 1;

    if (ball.wicket) {
      wickets += 1;
      if (ball.wicketType !== 'run_out') {
        bowler.wickets += 1;
      }
      const dismissedName = ball.dismissedBatter || ball.batter;
      const d = ensureBatter(dismissedName);
      d.out = true;
      const dismissalText =
        ball.wicketType === 'bowled'
          ? `b ${ball.bowler}`
          : ball.wicketType === 'lbw'
            ? `lbw b ${ball.bowler}`
            : ball.wicketType === 'stumped'
              ? `st wk b ${ball.bowler}`
              : ball.wicketType === 'run_out'
                ? 'run out'
                : `c field b ${ball.bowler}`;
      d.dismissal = dismissalText;

      fallOfWickets.push({
        wicketNumber: wickets,
        score: totalRuns,
        overs: formatOvers(legalBalls),
        batter: dismissedName,
        dismissal: dismissalText,
      });

      partnershipRuns = 0;
      partnershipBalls = 0;
    }
  }

  const battingCard: BatterStat[] = Array.from(battersMap.entries()).map(([name, b]) => ({
    name,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0',
    out: b.out,
    dismissal: b.dismissal,
  }));

  const bowlingCard: BowlerStat[] = Array.from(bowlersMap.entries()).map(([name, bw]) => {
    let maidens = 0;
    for (const [ov, ovRuns] of bw.overRunsTracker.entries()) {
      const ballsInThisOver = balls.filter(
        (b) => b.bowler === name && b.over === ov && b.legalBall,
      ).length;
      if (ballsInThisOver === 6 && ovRuns === 0) maidens += 1;
    }
    return {
      name,
      legalBalls: bw.legalBalls,
      overs: formatOvers(bw.legalBalls),
      maidens,
      runs: bw.runs,
      wickets: bw.wickets,
      economy: calcRunRate(bw.runs, bw.legalBalls),
    };
  });

  const overRuns = Array.from(overMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, data]) => ({ over, runs: data.runs, wickets: data.wickets }));

  return {
    innings: inningsNumber,
    battingTeam,
    bowlingTeam,
    runs: totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(totalRuns, legalBalls),
    target,
    requiredRunRate:
      target !== null
        ? calcRequiredRunRate(target, totalRuns, legalBalls, meta.oversPerInnings)
        : null,
    extras,
    battingCard,
    bowlingCard,
    fallOfWickets,
    overRuns,
    currentPartnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
      batters: activeBatters,
    },
  };
}

export function computeMatchFacts(meta: MatchMeta, cycleBalls: BallEvent[]): MatchFacts {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = buildInningsFacts(meta, 1, inn1Balls, null);
  const inningsList: InningsFacts[] = [inn1];

  let resultText: string | null = null;
  if (inn2Balls.length > 0 || meta.currentInnings === 2) {
    const target = inn1.runs + 1;
    const inn2 = buildInningsFacts(meta, 2, inn2Balls, target);
    inningsList.push(inn2);

    if (inn2.runs >= target) {
      const wicketsLeft = 10 - inn2.wickets;
      resultText = `${inn2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft !== 1 ? 's' : ''}`;
    } else if (inn2.legalBalls >= meta.oversPerInnings * 6 || inn2.wickets >= 10) {
      if (inn2.runs === inn1.runs) {
        resultText = 'Match tied!';
      } else {
        const margin = inn1.runs - inn2.runs;
        resultText = `${inn1.battingTeam} won by ${margin} run${margin !== 1 ? 's' : ''}`;
      }
    }
  }

  let topScorer: MatchFacts['topScorer'] = null;
  for (const inn of inningsList) {
    for (const b of inn.battingCard) {
      if (!topScorer || b.runs > topScorer.runs || (b.runs === topScorer.runs && b.balls < topScorer.balls)) {
        topScorer = { name: b.name, runs: b.runs, balls: b.balls, team: inn.battingTeam };
      }
    }
  }

  let topWicketTaker: MatchFacts['topWicketTaker'] = null;
  for (const inn of inningsList) {
    for (const bw of inn.bowlingCard) {
      if (
        !topWicketTaker ||
        bw.wickets > topWicketTaker.wickets ||
        (bw.wickets === topWicketTaker.wickets && bw.runs < topWicketTaker.runs)
      ) {
        topWicketTaker = {
          name: bw.name,
          wickets: bw.wickets,
          runs: bw.runs,
          economy: bw.economy,
          team: inn.bowlingTeam,
        };
      }
    }
  }

  const last6Balls = cycleBalls.slice(-6).map((b) => ({
    seq: b.seq,
    over: b.over,
    ballInOver: b.ballInOver,
    runs: b.runs,
    extraType: b.extraType,
    extraRuns: b.extraRuns,
    wicket: b.wicket,
    batter: b.batter,
    bowler: b.bowler,
  }));

  return {
    matchId: meta.id,
    title: meta.title,
    status: meta.status,
    tossWinner: meta.tossWinner,
    tossDecision: meta.tossDecision,
    oversPerInnings: meta.oversPerInnings,
    currentInnings: meta.currentInnings,
    innings: inningsList,
    topScorer,
    topWicketTaker,
    last6Balls,
    resultText,
  };
}

export function buildScoreboardSnapshot(
  meta: MatchMeta,
  facts: MatchFacts,
  cycleBalls: BallEvent[],
  strikerName: string,
  nonStrikerName: string,
  bowlerName: string,
): ScoreboardSnapshot {
  const currentInn =
    facts.innings.find((i) => i.innings === meta.currentInnings) ?? facts.innings[0];
  const inn1 = facts.innings[0];

  const currentInnBalls = cycleBalls.filter((b) => b.innings === currentInn.innings);
  const currentOverNum = Math.floor(currentInn.legalBalls / 6) + 1;
  // If an over just completed on the latest ball, show that completed over's balls until next over begins
  const latestBall = currentInnBalls[currentInnBalls.length - 1];
  const displayOver =
    latestBall && currentInn.legalBalls > 0 && currentInn.legalBalls % 6 === 0 && latestBall.legalBall
      ? latestBall.over
      : currentOverNum;

  const thisOver = currentInnBalls
    .filter((b) => b.over === displayOver)
    .map((b) => makeBallLabel(b));

  const highestStartedOver = currentInn.overRuns.reduce(
    (max, o) => (o.over > max ? o.over : max),
    0,
  );
  const nextOverCandidate = highestStartedOver + 1;
  const openPredictionOver =
    meta.status === 'completed' || nextOverCandidate > meta.oversPerInnings
      ? null
      : nextOverCandidate;

  const striker =
    currentInn.battingCard.find((b) => b.name === strikerName) ??
    ({
      name: strikerName,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: '0.0',
      out: false,
      dismissal: 'not out',
      onStrike: true,
    } satisfies BatterStat);

  const nonStriker =
    currentInn.battingCard.find((b) => b.name === nonStrikerName) ??
    ({
      name: nonStrikerName,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: '0.0',
      out: false,
      dismissal: 'not out',
      onStrike: false,
    } satisfies BatterStat);

  const currentBowler =
    currentInn.bowlingCard.find((bw) => bw.name === bowlerName) ??
    ({
      name: bowlerName,
      legalBalls: 0,
      overs: '0.0',
      maidens: 0,
      runs: 0,
      wickets: 0,
      economy: '0.00',
      current: true,
    } satisfies BowlerStat);

  return {
    matchId: meta.id,
    title: meta.title,
    teamHome: meta.teamHome,
    teamAway: meta.teamAway,
    teamHomeShort: meta.teamHomeShort,
    teamAwayShort: meta.teamAwayShort,
    battingTeam: currentInn.battingTeam,
    bowlingTeam: currentInn.bowlingTeam,
    status: meta.status,
    innings: currentInn.innings,
    oversPerInnings: meta.oversPerInnings,
    runs: currentInn.runs,
    wickets: currentInn.wickets,
    legalBalls: currentInn.legalBalls,
    overs: currentInn.overs,
    runRate: currentInn.runRate,
    target: currentInn.target,
    requiredRunRate: currentInn.requiredRunRate,
    openPredictionOver,
    striker: { ...striker, onStrike: true },
    nonStriker: { ...nonStriker, onStrike: false },
    currentBowler: { ...currentBowler, current: true },
    partnership: {
      runs: currentInn.currentPartnership.runs,
      balls: currentInn.currentPartnership.balls,
    },
    thisOver,
    resultText: facts.resultText,
    firstInningsSummary:
      currentInn.innings === 2
        ? {
            battingTeam: inn1.battingTeam,
            runs: inn1.runs,
            wickets: inn1.wickets,
            overs: inn1.overs,
          }
        : null,
  };
}
