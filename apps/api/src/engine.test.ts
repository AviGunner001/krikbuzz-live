import { describe, expect, it, afterEach, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { config } from './config.js';
import {
  buildScoreboardSnapshot,
  calcRequiredRunRate,
  calcRunRate,
  computeMatchFacts,
  formatOvers,
  isLegalDelivery,
  scorePredictionBucket,
  type MatchMeta,
} from './cricket.js';
import { createTestDb, type DbAdapter } from './db.js';
import {
  createPrediction,
  getLeaderboard,
  PredictionConflictError,
  PredictionLockedError,
  resolvePredictionsForOver,
} from './predictions.js';
import { MemorySlidingWindowLimiter } from './rateLimit.js';
import {
  answerMatchQuestion,
  buildDeterministicCommentary,
  checkDeterministicModeration,
  generateBallCommentary,
  generateInningsSummary,
} from './llm.js';
import type { PubSubAdapter } from './pubsub.js';
import { attachWebSocketServer } from './ws.js';
import type { BallEvent, WsEvent } from './types.js';

const DEMO_META: MatchMeta = {
  id: 'demo',
  title: 'India vs Australia — T5 Live Series',
  teamHome: 'India',
  teamAway: 'Australia',
  teamHomeShort: 'IND',
  teamAwayShort: 'AUS',
  tossWinner: 'India',
  tossDecision: 'bat',
  oversPerInnings: 5,
  status: 'live',
  currentInnings: 1,
  currentCycle: 1,
};

function makeBall(overrides: Partial<BallEvent>): BallEvent {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    legalBall: true,
    runs: 0,
    totalBallRuns: 0,
    extraType: 'none',
    extraRuns: 0,
    wicket: false,
    wicketType: null,
    dismissedBatter: null,
    batter: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    commentary: '',
    scoreboard: {} as BallEvent['scoreboard'],
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Cricket Math Engine', () => {
  it('distinguishes legal deliveries from wides and no-balls', () => {
    expect(isLegalDelivery('none')).toBe(true);
    expect(isLegalDelivery('bye')).toBe(true);
    expect(isLegalDelivery('leg_bye')).toBe(true);
    expect(isLegalDelivery('wide')).toBe(false);
    expect(isLegalDelivery('no_ball')).toBe(false);
  });

  it('formats overs and calculates CRR/RRR accurately', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(27)).toBe('4.3');
    expect(formatOvers(30)).toBe('5.0');

    expect(calcRunRate(0, 0)).toBe('0.00');
    expect(calcRunRate(45, 27)).toBe('10.00');
    expect(calcRequiredRunRate(60, 42, 24, 5)).toBe('18.00');
  });

  it('computes MatchFacts accurately with wides, no-balls, byes, and wickets', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, runs: 4, totalBallRuns: 4 }),
      makeBall({
        seq: 2,
        over: 1,
        ballInOver: 1,
        legalBall: false,
        runs: 0,
        extraType: 'wide',
        extraRuns: 1,
        totalBallRuns: 1,
      }),
      makeBall({
        seq: 3,
        over: 1,
        ballInOver: 1,
        legalBall: false,
        runs: 6,
        extraType: 'no_ball',
        extraRuns: 1,
        totalBallRuns: 7,
      }),
      makeBall({
        seq: 4,
        over: 1,
        ballInOver: 2,
        runs: 0,
        extraType: 'bye',
        extraRuns: 2,
        totalBallRuns: 2,
      }),
      makeBall({
        seq: 5,
        over: 1,
        ballInOver: 3,
        runs: 0,
        wicket: true,
        wicketType: 'bowled',
        dismissedBatter: 'Rohit Sharma',
      }),
    ];

    const facts = computeMatchFacts(DEMO_META, balls);
    const inn1 = facts.innings[0];

    expect(inn1.runs).toBe(14);
    expect(inn1.wickets).toBe(1);
    expect(inn1.legalBalls).toBe(3);
    expect(inn1.overs).toBe('0.3');
    expect(inn1.runRate).toBe('28.00');
    expect(inn1.extras).toEqual({ total: 4, wides: 1, noBalls: 1, byes: 2, legByes: 0 });

    const rohit = inn1.battingCard.find((b) => b.name === 'Rohit Sharma')!;
    // Wide does not count as ball faced; no-ball, bye, legal ball all count -> 4 balls faced
    expect(rohit.balls).toBe(4);
    expect(rohit.runs).toBe(10);
    expect(rohit.fours).toBe(1);
    expect(rohit.sixes).toBe(1);
    expect(rohit.out).toBe(true);

    const starc = inn1.bowlingCard.find((bw) => bw.name === 'Mitchell Starc')!;
    // Bowler concedes 4 + 1 (wide) + 7 (no-ball+6) = 12 (2 byes excluded)
    expect(starc.runs).toBe(12);
    expect(starc.wickets).toBe(1);
    expect(starc.overs).toBe('0.3');
  });
});

describe('Prediction Locking, Scoring, and DB Constraints', () => {
  let db: DbAdapter | null = null;

  afterEach(async () => {
    if (db) {
      await db.close();
      db = null;
    }
  });

  it('scores exact (10), adjacent (3), and opposite (0) buckets', () => {
    expect(scorePredictionBucket(4, '0-5')).toEqual({ points: 10, outcome: 'exact' });
    expect(scorePredictionBucket(4, '6-10')).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePredictionBucket(4, '11+')).toEqual({ points: 0, outcome: 'miss' });
    expect(scorePredictionBucket(12, '6-10')).toEqual({ points: 3, outcome: 'adjacent' });
    expect(scorePredictionBucket(12, '11+')).toEqual({ points: 10, outcome: 'exact' });
  });

  it('enforces unique constraint (409) and over-started lock rule', async () => {
    db = await createTestDb();
    const userId = randomUUID();
    await db.query(
      `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, 'fan@test.dev', 'hash', 'Fan 1', 'fan')`,
      [userId],
    );

    // Valid prediction for Over 2 before it starts
    const pred = await createPrediction(db, {
      matchId: 'demo',
      userId,
      innings: 1,
      over: 2,
      bucket: '6-10',
    });
    expect(pred.bucket).toBe('6-10');

    // Duplicate prediction for same (match_id, user_id, innings, over) must reject with 409
    await expect(
      createPrediction(db, {
        matchId: 'demo',
        userId,
        innings: 1,
        over: 2,
        bucket: '11+',
      }),
    ).rejects.toBeInstanceOf(PredictionConflictError);

    // Simulate Over 1 having started
    await db.query(
      `INSERT INTO balls (
         match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
         runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
         dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json
       ) VALUES ('demo', 1, 1, 1, 1, 1, true, 4, 4, 'none', 0, false, null, null, 'Rohit Sharma', 'Yashasvi Jaiswal', 'Mitchell Starc', 'Four!', '{}'::jsonb)`,
    );

    // Prediction for Over 1 must be locked
    await expect(
      createPrediction(db, {
        matchId: 'demo',
        userId,
        innings: 1,
        over: 1,
        bucket: '0-5',
      }),
    ).rejects.toBeInstanceOf(PredictionLockedError);

    // Insert Over 2 ball totaling 8 runs and resolve Over 2 predictions
    await db.query(
      `INSERT INTO balls (
         match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
         runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
         dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json
       ) VALUES ('demo', 2, 1, 1, 2, 1, true, 6, 6, 'none', 0, false, null, null, 'Rohit Sharma', 'Yashasvi Jaiswal', 'Pat Cummins', 'Six!', '{}'::jsonb),
               ('demo', 3, 1, 1, 2, 2, true, 2, 2, 'none', 0, false, null, null, 'Rohit Sharma', 'Yashasvi Jaiswal', 'Pat Cummins', 'Two!', '{}'::jsonb)`,
    );

    const resolved = await resolvePredictionsForOver(db, 'demo', 1, 1, 2);
    expect(resolved.actualRuns).toBe(8);
    expect(resolved.resolvedCount).toBe(1);

    const lb = await getLeaderboard(db, 'demo');
    expect(lb[0].totalPoints).toBe(10);
    expect(lb[0].exactHits).toBe(1);
  });
});

describe('Sliding Window Rate Limiter', () => {
  it('allows 5 messages in 10s, blocks 6th with Retry-After, and resets after window', async () => {
    const limiter = new MemorySlidingWindowLimiter(5, 10_000);
    const key = 'chat:demo:user1';
    const t0 = 1_000_000;

    for (let i = 0; i < 5; i++) {
      const res = await limiter.checkAndConsume(key, t0 + i * 200);
      expect(res.allowed).toBe(true);
    }

    const blocked = await limiter.checkAndConsume(key, t0 + 1500);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);

    const afterWindow = await limiter.checkAndConsume(key, t0 + 10_001);
    expect(afterWindow.allowed).toBe(true);
  });
});

describe('MatchFacts Grounding & Moderation', () => {
  beforeAll(() => {
    // Keep unit tests deterministic and offline-safe even when .env configures a live LLM key
    config.llmProvider = 'fallback';
  });

  it('answers grounded questions accurately and refuses unanswerable ones', async () => {
    const balls = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, runs: 6, totalBallRuns: 6 }),
      makeBall({ seq: 2, over: 1, ballInOver: 2, runs: 4, totalBallRuns: 4, batter: 'Yashasvi Jaiswal' }),
    ];
    const facts = computeMatchFacts(DEMO_META, balls);

    const topScorerAns = await answerMatchQuestion(facts, 'Who is the top scorer?');
    expect(topScorerAns).toContain('Rohit Sharma');
    expect(topScorerAns).toContain('6 runs');

    const ageRefusal = await answerMatchQuestion(facts, 'What is Rohit Sharma age?');
    expect(ageRefusal.toLowerCase()).toContain('not available');

    const weatherRefusal = await answerMatchQuestion(facts, 'What is the weather forecast today?');
    expect(weatherRefusal.toLowerCase()).toContain('not included');

    const boundariesAns = await answerMatchQuestion(facts, 'How many sixes and fours so far?');
    expect(boundariesAns).toContain('1 four');
    expect(boundariesAns).toContain('1 six');

    const coachRefusal = await answerMatchQuestion(facts, 'Who is the head coach?');
    expect(coachRefusal.toLowerCase()).toContain('not recorded');

    const summary = await generateInningsSummary(facts.innings[0]);
    expect(summary).toHaveLength(3);
    expect(summary[0]).toContain('10/0');

    const line = await generateBallCommentary(balls[0]);
    expect(line).toContain('Rohit Sharma');
  });

  it('computes openPredictionOver accurately at over boundary (6 legal balls)', () => {
    const sixBalls = Array.from({ length: 6 }, (_, i) =>
      makeBall({ seq: i + 1, over: 1, ballInOver: i + 1, runs: 1, totalBallRuns: 1 }),
    );
    const facts = computeMatchFacts(DEMO_META, sixBalls);
    const snapshot = buildScoreboardSnapshot(
      DEMO_META,
      facts,
      sixBalls,
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Pat Cummins',
    );
    expect(snapshot.overs).toBe('1.0');
    expect(snapshot.openPredictionOver).toBe(2);
  });

  it('blocks profanity and targeted slurs, and allows normal cricket banter', () => {
    expect(checkDeterministicModeration('What a classic cover drive!').allowed).toBe(true);
    expect(checkDeterministicModeration('you are a fucking idiot').allowed).toBe(false);
    expect(checkDeterministicModeration('U are gay').allowed).toBe(false);
  });

  it('formats commentary with cricket over notation and avoids bowler credit on run outs', () => {
    const overTwoBall = makeBall({ over: 2, ballInOver: 3, runs: 4, totalBallRuns: 4 });
    expect(buildDeterministicCommentary(overTwoBall).startsWith('1.3 ')).toBe(true);

    const runOutBall = makeBall({
      over: 2,
      ballInOver: 4,
      wicket: true,
      wicketType: 'run_out',
      dismissedBatter: 'Rohit Sharma',
      bowler: 'Pat Cummins',
    });
    const runOutText = buildDeterministicCommentary(runOutBall);
    expect(runOutText.startsWith('1.4 ')).toBe(true);
    expect(runOutText).toContain('run out by a direct hit');
    expect(runOutText).not.toContain('Pat Cummins');
    expect(runOutText).not.toContain('is direct hit');
  });
});

describe('Multi-Instance WebSocket Pub/Sub Fan-Out', () => {
  it('delivers ball events published on instance 1 to a WS client connected on instance 2', async () => {
    const db = await createTestDb();
    const sharedBus = new EventEmitter();
    const makePubSub = (): PubSubAdapter => ({
      mode: 'memory',
      async publish(matchId, event) {
        sharedBus.emit(`match:${matchId}:events`, JSON.stringify(event));
      },
      subscribe(matchId, handler) {
        const ch = `match:${matchId}:events`;
        const fn = (raw: string) => handler(JSON.parse(raw) as WsEvent);
        sharedBus.on(ch, fn);
        return () => sharedBus.off(ch, fn);
      },
      async close() {},
    });

    const pubSub1 = makePubSub();
    const pubSub2 = makePubSub();
    const server1 = createServer();
    const server2 = createServer();
    attachWebSocketServer(server1, db, pubSub1);
    attachWebSocketServer(server2, db, pubSub2);

    await new Promise<void>((r) => server1.listen(0, '127.0.0.1', r));
    await new Promise<void>((r) => server2.listen(0, '127.0.0.1', r));

    const addr2 = server2.address() as { port: number };
    const ws = new WebSocket(`ws://127.0.0.1:${addr2.port}/ws?matchId=demo&since=0`);

    const received = new Promise<WsEvent>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out waiting for cross-instance event')), 3000);
      ws.on('message', (raw) => {
        const ev = JSON.parse(raw.toString()) as WsEvent;
        if (ev.type === 'ball') {
          clearTimeout(t);
          resolve(ev);
        }
      });
    });

    await new Promise<void>((r) => ws.on('open', r));
    await new Promise((r) => setTimeout(r, 80));

    const ball = makeBall({ seq: 42, runs: 6, totalBallRuns: 6 });
    await pubSub1.publish('demo', { type: 'ball', seq: 42, emittedAt: Date.now(), ball });

    const ev = await received;
    expect(ev.type).toBe('ball');
    if (ev.type === 'ball') {
      expect(ev.seq).toBe(42);
      expect(ev.ball.runs).toBe(6);
    }

    ws.close();
    await new Promise<void>((r) => server1.close(() => r()));
    await new Promise<void>((r) => server2.close(() => r()));
    await db.close();
  });
});

describe('Persistent Storage Across Restart', () => {
  it('persists users, balls, predictions, and chat across DB close and reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'krikbuzz-persist-'));
    try {
      const db1 = await createTestDb(dir);
      const userId = randomUUID();
      await db1.query(
        `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, 'persist@test.dev', 'hash', 'Persist Fan', 'fan')`,
        [userId],
      );
      await db1.query(
        `INSERT INTO chat_messages (match_id, user_id, user_name, text) VALUES ('demo', $1, 'Persist Fan', 'Hello persistent world')`,
        [userId],
      );
      await createPrediction(db1, {
        matchId: 'demo',
        userId,
        innings: 1,
        over: 1,
        bucket: '6-10',
      });
      await db1.close();

      const db2 = await createTestDb(dir);
      const userRes = await db2.query<{ name: string }>(`SELECT name FROM users WHERE id = $1`, [userId]);
      const chatRes = await db2.query<{ text: string }>(`SELECT text FROM chat_messages WHERE user_id = $1`, [userId]);
      const predRes = await db2.query<{ bucket: string }>(`SELECT bucket FROM predictions WHERE user_id = $1`, [userId]);

      expect(userRes.rows[0]?.name).toBe('Persist Fan');
      expect(chatRes.rows[0]?.text).toBe('Hello persistent world');
      expect(predRes.rows[0]?.bucket).toBe('6-10');
      await db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});
