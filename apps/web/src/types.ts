export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export type ExtraType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped' | null;

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: string;
  out: boolean;
  dismissal: string;
  onStrike?: boolean;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: string;
  current?: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissal: string;
}

export interface InningsFacts {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  target: number | null;
  requiredRunRate: string | null;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  battingCard: BatterStat[];
  bowlingCard: BowlerStat[];
  fallOfWickets: FallOfWicket[];
  overRuns: { over: number; runs: number; wickets: number }[];
  currentPartnership: { runs: number; balls: number; batters: string[] };
}

export interface MatchFacts {
  matchId: string;
  title: string;
  status: string;
  tossWinner: string;
  tossDecision: string;
  oversPerInnings: number;
  currentInnings: number;
  innings: InningsFacts[];
  topScorer: { name: string; runs: number; balls: number; team: string } | null;
  topWicketTaker: { name: string; wickets: number; runs: number; economy: string; team: string } | null;
  resultText: string | null;
}

export interface BallLabel {
  seq: number;
  label: string;
  runs: number;
  wicket: boolean;
  extraType: ExtraType;
  boundary: 4 | 6 | 0;
}

export interface ScoreboardSnapshot {
  matchId: string;
  title: string;
  teamHome: string;
  teamAway: string;
  teamHomeShort: string;
  teamAwayShort: string;
  battingTeam: string;
  bowlingTeam: string;
  status: string;
  innings: number;
  oversPerInnings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  target: number | null;
  requiredRunRate: string | null;
  openPredictionOver?: number | null;
  striker: BatterStat | null;
  nonStriker: BatterStat | null;
  currentBowler: BowlerStat | null;
  partnership: { runs: number; balls: number };
  thisOver: BallLabel[];
  resultText: string | null;
  firstInningsSummary: {
    battingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
  } | null;
}

export interface BallEvent {
  id?: number;
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  legalBall: boolean;
  runs: number;
  totalBallRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary: string;
  scoreboard: ScoreboardSnapshot;
  createdAt: string;
}

export interface InningsSummaryEvent {
  matchId: string;
  cycle: number;
  innings: number;
  battingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  highlights: string[];
  createdAt: string;
}

export interface MatchOverview {
  id: string;
  title: string;
  status: string;
  currentInnings: number;
  oversPerInnings: number;
  teams: string[];
  teamHome: string;
  teamAway: string;
  teamHomeShort: string;
  teamAwayShort: string;
  tossWinner: string;
  tossDecision: string;
  score: number;
  wickets: number;
  overs: string;
  runRate: string;
  battingTeam: string;
  bowlingTeam: string;
  latestSeq: number;
  scoreboard: ScoreboardSnapshot;
  facts: MatchFacts;
  inningsSummaries: InningsSummaryEvent[];
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: number;
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
  actualRuns: number | null;
  outcome: 'exact' | 'adjacent' | 'miss' | null;
  resolved: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  totalPoints: number;
  predictionsCount: number;
  exactHits: number;
  nearHits: number;
  accuracy: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
  optimistic?: boolean;
}

export type WsEvent =
  | { type: 'ball'; seq: number; emittedAt: number; ball: BallEvent }
  | { type: 'commentary'; seq: number; matchId: string; commentary: string }
  | { type: 'wicket_alert'; seq: number; matchId: string; batter: string; bowler: string; wicketType: WicketType; score: string; overs: string }
  | { type: 'innings_summary'; matchId: string; summary: InningsSummaryEvent }
  | { type: 'chat'; matchId: string; message: ChatMessage }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[]; resolvedOver?: { innings: number; over: number; actualRuns: number } };
