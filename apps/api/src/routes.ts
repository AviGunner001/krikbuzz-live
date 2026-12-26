import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  optionalAuth,
  requireAuth,
  requireRole,
  signToken,
  type AuthRequest,
} from './auth.js';
import {
  AUSTRALIA_BOWLERS,
  AUSTRALIA_SQUAD,
  INDIA_BOWLERS,
  INDIA_SQUAD,
  buildScoreboardSnapshot,
  computeMatchFacts,
  getTeamsForInnings,
} from './cricket.js';
import { isUniqueViolation, type DbAdapter } from './db.js';
import { answerMatchQuestion, moderateChatMessage } from './llm.js';
import {
  createPrediction,
  getLeaderboard,
  getUserPredictions,
  PredictionConflictError,
  PredictionLockedError,
} from './predictions.js';
import type { PubSubAdapter } from './pubsub.js';
import type { SlidingWindowRateLimiter } from './rateLimit.js';
import {
  getCycleBalls,
  getMatchMeta,
  type ForcedDeliveryType,
  type MatchSimulator,
} from './simulator.js';
import { fetchBallsSince } from './ws.js';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(60),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1).max(400),
});

const askSchema = z.object({
  question: z.string().trim().min(1).max(400),
});

const simulateSchema = z
  .object({
    action: z.enum(['ball', 'pause', 'resume', 'speed']).optional(),
    event: z.enum(['wicket', 'six', 'four', 'wide', 'no_ball', 'dot', 'single']).optional(),
    intervalMs: z.number().int().min(250).max(30_000).optional(),
  })
  .optional();

export function createApiRouter(deps: {
  db: DbAdapter;
  pubSub: PubSubAdapter;
  chatLimiter: SlidingWindowRateLimiter;
  simulator: MatchSimulator;
}): Router {
  const { db, pubSub, chatLimiter, simulator } = deps;
  const router = Router();
  const paramId = (val: string | string[]): string => (Array.isArray(val) ? val[0] : val);

  // 1. Health
  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // 2. Auth Signup (always creates 'fan' role)
  router.post('/auth/signup', async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signup payload', details: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const name = parsed.data.name.trim();
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const id = randomUUID();

    try {
      await db.query(
        `INSERT INTO users (id, email, password_hash, name, role)
         VALUES ($1, $2, $3, $4, 'fan')`,
        [id, email, passwordHash, name],
      );
      const user = { id, email, name, role: 'fan' as const };
      const token = signToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      if (isUniqueViolation(err)) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }
      res.status(500).json({ error: 'Failed to create account' });
    }
  });

  // 3. Auth Login
  router.post('/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid login payload' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const result = await db.query<{
      id: string;
      email: string;
      password_hash: string;
      name: string;
      role: 'fan' | 'admin';
    }>(`SELECT id, email, password_hash, name, role FROM users WHERE email = $1`, [email]);

    if (result.rowCount === 0) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const row = result.rows[0];
    const ok = await bcrypt.compare(parsed.data.password, row.password_hash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const user = { id: row.id, email: row.email, name: row.name, role: row.role };
    const token = signToken(user);
    res.status(200).json({ token, user });
  });

  // 4. List Matches with Live State
  router.get('/matches', async (_req, res) => {
    const matchesRes = await db.query<{ id: string }>(`SELECT id FROM matches ORDER BY id ASC`);
    const matches = [];

    for (const row of matchesRes.rows) {
      const meta = await getMatchMeta(db, row.id);
      if (!meta) continue;
      const cycleBalls = await getCycleBalls(db, meta.id, meta.currentCycle);
      const facts = computeMatchFacts(meta, cycleBalls);
      const currentInn =
        facts.innings.find((i) => i.innings === meta.currentInnings) ?? facts.innings[0];
      const latestBall = cycleBalls[cycleBalls.length - 1];
      const { battingTeam } = getTeamsForInnings(meta, meta.currentInnings);
      const defaultBatSquad = battingTeam === meta.teamHome ? INDIA_SQUAD : AUSTRALIA_SQUAD;
      const defaultBowlSquad = battingTeam === meta.teamHome ? AUSTRALIA_BOWLERS : INDIA_BOWLERS;
      const scoreboard =
        latestBall && latestBall.innings === meta.currentInnings
          ? latestBall.scoreboard
          : buildScoreboardSnapshot(
              meta,
              facts,
              cycleBalls,
              defaultBatSquad[0],
              defaultBatSquad[1],
              defaultBowlSquad[0],
            );

      const summariesRes = await db.query<{
        innings: number;
        batting_team: string;
        total_runs: number;
        wickets: number;
        overs: string;
        highlights_json: string[];
        created_at: string;
      }>(
        `SELECT innings, batting_team, total_runs, wickets, overs, highlights_json, created_at
         FROM innings_summaries
         WHERE match_id = $1 AND cycle = $2
         ORDER BY innings ASC`,
        [meta.id, meta.currentCycle],
      );

      matches.push({
        id: meta.id,
        title: meta.title,
        status: meta.status,
        currentInnings: meta.currentInnings,
        oversPerInnings: meta.oversPerInnings,
        teams: [meta.teamHome, meta.teamAway],
        teamHome: meta.teamHome,
        teamAway: meta.teamAway,
        teamHomeShort: meta.teamHomeShort,
        teamAwayShort: meta.teamAwayShort,
        tossWinner: meta.tossWinner,
        tossDecision: meta.tossDecision,
        score: currentInn.runs,
        wickets: currentInn.wickets,
        overs: currentInn.overs,
        runRate: currentInn.runRate,
        battingTeam: currentInn.battingTeam,
        bowlingTeam: currentInn.bowlingTeam,
        latestSeq: latestBall?.seq ?? 0,
        scoreboard,
        facts,
        inningsSummaries: summariesRes.rows.map((s) => ({
          matchId: meta.id,
          cycle: meta.currentCycle,
          innings: s.innings,
          battingTeam: s.batting_team,
          totalRuns: s.total_runs,
          wickets: s.wickets,
          overs: s.overs,
          highlights:
            typeof s.highlights_json === 'string'
              ? JSON.parse(s.highlights_json)
              : s.highlights_json,
          createdAt: String(s.created_at),
        })),
      });
    }

    res.status(200).json({ matches });
  });

  // 5. Balls since seq
  router.get('/matches/:id/balls', async (req, res) => {
    const matchId = paramId(req.params.id);
    const meta = await getMatchMeta(db, matchId);
    if (!meta) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const rawSince = Number(req.query.since ?? '0');
    const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;
    const compact = req.query.compact === '1';
    const allBalls = await fetchBallsSince(db, matchId, since);
    if (compact && since === 0 && allBalls.length > 0) {
      const latestCycle = allBalls[allBalls.length - 1].cycle;
      const cycleBalls = allBalls.filter((b) => b.cycle === latestCycle);
      const lastIdx = cycleBalls.length - 1;
      const trimmed = cycleBalls.map((b, idx) =>
        idx === lastIdx
          ? b
          : {
              ...b,
              scoreboard: {
                battingTeam: b.scoreboard.battingTeam,
                runs: b.scoreboard.runs,
                wickets: b.scoreboard.wickets,
              },
            },
      );
      res.status(200).json({ balls: trimmed });
      return;
    }
    res.status(200).json({ balls: allBalls });
  });

  // 6a. User's predictions
  router.get('/matches/:id/predictions', requireAuth, async (req: AuthRequest, res) => {
    const predictions = await getUserPredictions(db, paramId(req.params.id), req.user!.id);
    res.status(200).json({ predictions });
  });

  // 6b. Create Prediction (Authenticated)
  router.post('/matches/:id/predictions', requireAuth, async (req: AuthRequest, res) => {
    const matchId = paramId(req.params.id);
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid prediction payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const prediction = await createPrediction(db, {
        matchId,
        userId: req.user!.id,
        innings: parsed.data.innings,
        over: parsed.data.over,
        bucket: parsed.data.bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      if (err instanceof PredictionConflictError || err instanceof PredictionLockedError) {
        res.status(409).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message === 'Match not found') {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      res.status(500).json({ error: 'Failed to create prediction' });
    }
  });

  // 7. Leaderboard
  router.get('/matches/:id/leaderboard', async (req, res) => {
    const matchId = paramId(req.params.id);
    const meta = await getMatchMeta(db, matchId);
    if (!meta) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const leaderboard = await getLeaderboard(db, matchId);
    res.status(200).json({ leaderboard });
  });

  // 8a. Fetch recent chat messages
  router.get('/matches/:id/chat', async (req, res) => {
    const matchId = paramId(req.params.id);
    const chatRes = await db.query<{
      id: number;
      match_id: string;
      user_id: string;
      user_name: string;
      text: string;
      created_at: string;
    }>(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM chat_messages
       WHERE match_id = $1
       ORDER BY id DESC
       LIMIT 60`,
      [matchId],
    );
    const messages = chatRes.rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      text: r.text,
      createdAt: String(r.created_at),
    }));
    res.status(200).json({ messages });
  });

  // 8b. Post Fan Chat (Authenticated + Sliding Window Rate Limit + AI Moderation)
  router.post('/matches/:id/chat', requireAuth, async (req: AuthRequest, res) => {
    const matchId = paramId(req.params.id);
    const meta = await getMatchMeta(db, matchId);
    if (!meta) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message text is required (1-400 characters)' });
      return;
    }

    const rateKey = `chat:${matchId}:${req.user!.id}`;
    const rl = await chatLimiter.checkAndConsume(rateKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds',
        retryAfterSec: rl.retryAfterSec,
      });
      return;
    }

    const moderation = await moderateChatMessage(parsed.data.text);
    if (!moderation.allowed) {
      res.status(422).json({
        error: 'Message blocked by moderation',
        reason: moderation.reason || 'Inappropriate content',
      });
      return;
    }

    const insRes = await db.query<{ id: number; created_at: string }>(
      `INSERT INTO chat_messages (match_id, user_id, user_name, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, created_at`,
      [matchId, req.user!.id, req.user!.name, parsed.data.text],
    );

    const message = {
      id: insRes.rows[0].id,
      matchId,
      userId: req.user!.id,
      userName: req.user!.name,
      text: parsed.data.text,
      createdAt: String(insRes.rows[0].created_at),
    };

    await pubSub.publish(matchId, {
      type: 'chat',
      matchId,
      message,
    });

    res.status(201).json({ message });
  });

  // 9. Ask the Match (Grounded AI Q&A)
  router.post('/matches/:id/ask', optionalAuth, async (req, res) => {
    const matchId = paramId(req.params.id);
    const meta = await getMatchMeta(db, matchId);
    if (!meta) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Question is required' });
      return;
    }

    const cycleBalls = await getCycleBalls(db, matchId, meta.currentCycle);
    const facts = computeMatchFacts(meta, cycleBalls);
    const answer = await answerMatchQuestion(facts, parsed.data.question);
    res.status(200).json({ answer });
  });

  // 10. Admin Simulator Control
  router.post(
    '/matches/:id/simulate',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      const matchId = paramId(req.params.id);
      const meta = await getMatchMeta(db, matchId);
      if (!meta) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid simulate payload' });
        return;
      }

      const body = parsed.data ?? {};
      if (body.intervalMs !== undefined) {
        simulator.setIntervalMs(body.intervalMs);
      }
      if (body.action === 'pause') {
        simulator.setPaused(true);
        res.status(200).json({ status: 'paused', simulator: simulator.getStatus() });
        return;
      }
      if (body.action === 'resume') {
        simulator.setPaused(false);
        res.status(200).json({ status: 'running', simulator: simulator.getStatus() });
        return;
      }
      if (body.action === 'speed') {
        res.status(200).json({ status: 'updated', simulator: simulator.getStatus() });
        return;
      }

      const ball = await simulator.bowlNextBall(body.event as ForcedDeliveryType | undefined);
      res.status(200).json({
        status: 'simulated',
        ball,
        simulator: simulator.getStatus(),
      });
    },
  );

  return router;
}
