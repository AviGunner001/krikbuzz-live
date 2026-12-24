import { isUniqueViolation, type DbAdapter } from './db.js';
import { scorePredictionBucket } from './cricket.js';
import type { LeaderboardEntry, PredictionBucket, PredictionRecord } from './types.js';

export class PredictionConflictError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
  }
}

export class PredictionLockedError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
  }
}

export async function createPrediction(
  db: DbAdapter,
  input: {
    matchId: string;
    userId: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  },
): Promise<PredictionRecord> {
  const { matchId, userId, innings, over, bucket } = input;

  // Check if the match exists and get current cycle + oversPerInnings
  const matchRes = await db.query<{
    id: string;
    overs_per_innings: number;
    current_innings: number;
    current_cycle: number;
  }>(`SELECT id, overs_per_innings, current_innings, current_cycle FROM matches WHERE id = $1`, [
    matchId,
  ]);
  if (matchRes.rowCount === 0) {
    throw new Error('Match not found');
  }
  const match = matchRes.rows[0];
  if (over < 1 || over > match.overs_per_innings) {
    throw new PredictionLockedError(`Over must be between 1 and ${match.overs_per_innings}`);
  }
  if (innings < match.current_innings) {
    throw new PredictionLockedError(`Innings ${innings} has already finished`);
  }

  // Lock rule: reject if any ball for (innings, over) in current cycle has already been bowled
  const startedRes = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, match.current_cycle, innings, over],
  );
  if (Number(startedRes.rows[0]?.cnt ?? 0) > 0) {
    throw new PredictionLockedError(
      `Predictions for Innings ${innings}, Over ${over} are locked because the over has already started`,
    );
  }

  try {
    const insertRes = await db.query<{
      id: number;
      match_id: string;
      user_id: string;
      innings: number;
      over: number;
      bucket: PredictionBucket;
      points: number | null;
      actual_runs: number | null;
      outcome: 'exact' | 'adjacent' | 'miss' | null;
      resolved: boolean;
      created_at: string;
    }>(
      `INSERT INTO predictions (match_id, cycle, user_id, innings, over, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, match_id, user_id, innings, over, bucket, points, actual_runs, outcome, resolved, created_at`,
      [matchId, match.current_cycle, userId, innings, over, bucket],
    );

    const row = insertRes.rows[0];
    return {
      id: row.id,
      matchId: row.match_id,
      userId: row.user_id,
      innings: row.innings,
      over: row.over,
      bucket: row.bucket,
      points: row.points,
      actualRuns: row.actual_runs,
      outcome: row.outcome,
      resolved: row.resolved,
      createdAt: String(row.created_at),
    };
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new PredictionConflictError(
        `You already submitted a prediction for Innings ${innings}, Over ${over}`,
      );
    }
    throw err;
  }
}

export async function resolvePredictionsForOver(
  db: DbAdapter,
  matchId: string,
  cycle: number,
  innings: number,
  over: number,
): Promise<{ resolvedCount: number; actualRuns: number }> {
  const runsRes = await db.query<{ total_runs: string }>(
    `SELECT COALESCE(SUM(total_ball_runs), 0)::text AS total_runs
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, cycle, innings, over],
  );
  const actualRuns = Number(runsRes.rows[0]?.total_runs ?? 0);

  const pendingRes = await db.query<{ id: number; bucket: PredictionBucket }>(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND resolved = FALSE`,
    [matchId, cycle, innings, over],
  );

  for (const pred of pendingRes.rows) {
    const scored = scorePredictionBucket(actualRuns, pred.bucket);
    await db.query(
      `UPDATE predictions
       SET points = $1, actual_runs = $2, outcome = $3, resolved = TRUE
       WHERE id = $4`,
      [scored.points, actualRuns, scored.outcome, pred.id],
    );
  }

  return { resolvedCount: pendingRes.rowCount, actualRuns };
}

export async function getUserPredictions(
  db: DbAdapter,
  matchId: string,
  userId: string,
): Promise<PredictionRecord[]> {
  const res = await db.query<{
    id: number;
    match_id: string;
    user_id: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
    points: number | null;
    actual_runs: number | null;
    outcome: 'exact' | 'adjacent' | 'miss' | null;
    resolved: boolean;
    created_at: string;
  }>(
    `SELECT p.id, p.match_id, p.user_id, p.innings, p.over, p.bucket,
            p.points, p.actual_runs, p.outcome, p.resolved, p.created_at
     FROM predictions p
     JOIN matches m ON m.id = p.match_id
     WHERE p.match_id = $1 AND p.user_id = $2 AND p.cycle = m.current_cycle
     ORDER BY p.innings DESC, p.over DESC`,
    [matchId, userId],
  );
  return res.rows.map((row) => ({
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    innings: row.innings,
    over: row.over,
    bucket: row.bucket,
    points: row.points,
    actualRuns: row.actual_runs,
    outcome: row.outcome,
    resolved: row.resolved,
    createdAt: String(row.created_at),
  }));
}

export async function getLeaderboard(
  db: DbAdapter,
  matchId: string,
): Promise<LeaderboardEntry[]> {
  const res = await db.query<{
    user_id: string;
    name: string;
    total_points: string;
    predictions_count: string;
    exact_hits: string;
    near_hits: string;
  }>(
    `SELECT
       u.id AS user_id,
       u.name,
       COALESCE(SUM(p.points), 0)::text AS total_points,
       COUNT(p.id) FILTER (WHERE p.resolved = TRUE)::text AS predictions_count,
       COUNT(p.id) FILTER (WHERE p.outcome = 'exact')::text AS exact_hits,
       COUNT(p.id) FILTER (WHERE p.outcome = 'adjacent')::text AS near_hits
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY COALESCE(SUM(p.points), 0) DESC, COUNT(p.id) FILTER (WHERE p.outcome = 'exact') DESC, u.name ASC
     LIMIT 50`,
    [matchId],
  );

  return res.rows.map((row) => {
    const count = Number(row.predictions_count);
    const exact = Number(row.exact_hits);
    const near = Number(row.near_hits);
    const accuracy = count > 0 ? Math.round(((exact + near * 0.5) / count) * 100) : 0;
    return {
      userId: row.user_id,
      name: row.name,
      totalPoints: Number(row.total_points),
      predictionsCount: count,
      exactHits: exact,
      nearHits: near,
      accuracy,
    };
  });
}
