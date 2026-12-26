import { DurableObject } from 'cloudflare:workers';
import {
  AUSTRALIA_BOWLERS,
  AUSTRALIA_SQUAD,
  INDIA_BOWLERS,
  INDIA_SQUAD,
  buildScoreboardSnapshot,
  computeMatchFacts,
  getTeamsForInnings,
  isLegalDelivery,
  scorePredictionBucket,
  type MatchMeta,
} from '../../api/src/cricket.js';
import type {
  BallEvent,
  ChatMessage,
  ExtraType,
  InningsSummaryEvent,
  LeaderboardEntry,
  PredictionBucket,
  PredictionRecord,
  WicketType,
  WsEvent,
} from '../../api/src/types.js';
import { hashPassword, signJwt, verifyJwt, verifyPassword, type AuthUser } from './authWorker.js';
import {
  answerMatchQuestion,
  buildDeterministicCommentary,
  checkDeterministicModeration,
  generateBallCommentary,
  generateInningsSummary,
  moderateChatMessage,
  type LlmConfig,
} from './llmWorker.js';

interface Env {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  WEB_ORIGIN?: string;
  MATCH_ROOM: DurableObjectNamespace<MatchRoom>;
  JWT_SECRET?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_NAME?: string;
  SIM_INTERVAL_MS?: string;
  DEMO_OVERS_PER_INNINGS?: string;
  LLM_PROVIDER?: string;
  LLM_API_KEY?: string;
  LLM_MODEL?: string;
}

type ForcedDeliveryType = 'wicket' | 'six' | 'four' | 'wide' | 'no_ball' | 'dot' | 'single';

interface WsAttachment {
  lastSentSeq: number;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rawJsonResponse(json: string, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(json, {
    status,
    headers: {
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function buildCompactBalls(balls: BallEvent[]): BallEvent[] {
  if (balls.length === 0) return balls;
  const lastIdx = balls.length - 1;
  return balls.map((b, idx) =>
    idx === lastIdx
      ? b
      : {
          ...b,
          scoreboard: {
            battingTeam: b.scoreboard.battingTeam,
            runs: b.scoreboard.runs,
            wickets: b.scoreboard.wickets,
          } as BallEvent['scoreboard'],
        },
  );
}

function extractBearer(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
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
    return { runs: 0, extraType: 'none', extraRuns: 0, wicket: true, wicketType: types[Math.floor(Math.random() * types.length)] };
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
  return { runs: 0, extraType: 'none', extraRuns: 0, wicket: true, wicketType: wTypes[Math.floor(Math.random() * wTypes.length)] };
}

function getSquadsForInnings(meta: MatchMeta, innings: number): { battingSquad: string[]; bowlingSquad: string[] } {
  const { battingTeam } = getTeamsForInnings(meta, innings);
  return battingTeam === meta.teamHome
    ? { battingSquad: INDIA_SQUAD, bowlingSquad: AUSTRALIA_BOWLERS }
    : { battingSquad: AUSTRALIA_SQUAD, bowlingSquad: INDIA_BOWLERS };
}

function deriveCreaseState(meta: MatchMeta, innings: number, innBalls: BallEvent[]) {
  const { battingSquad, bowlingSquad } = getSquadsForInnings(meta, innings);
  if (innBalls.length === 0) {
    return { striker: battingSquad[0], nonStriker: battingSquad[1], bowler: bowlingSquad[0] };
  }

  let striker = battingSquad[0];
  let nonStriker = battingSquad[1];
  const used = new Set<string>([striker, nonStriker]);
  let legalCount = 0;
  let lastBowler = bowlingSquad[0];

  for (const b of innBalls) {
    striker = b.batter;
    nonStriker = b.nonStriker;
    used.add(striker);
    used.add(nonStriker);
    lastBowler = b.bowler;
    if (b.legalBall) legalCount += 1;

    if (b.wicket) {
      const nextBat = battingSquad.find((p) => !used.has(p));
      if (nextBat) {
        used.add(nextBat);
        if (b.dismissedBatter === nonStriker) nonStriker = nextBat;
        else striker = nextBat;
      }
    } else {
      const ran =
        b.runs +
        (b.extraType === 'bye' || b.extraType === 'leg_bye'
          ? b.extraRuns
          : b.extraType === 'wide'
            ? Math.max(0, b.extraRuns - 1)
            : 0);
      if (ran % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
    }

    if (b.legalBall && legalCount % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const overJustEnded = innBalls[innBalls.length - 1].legalBall && legalCount % 6 === 0;
  let nextBowler = lastBowler;
  if (overJustEnded) {
    const prevIdx = bowlingSquad.indexOf(lastBowler);
    nextBowler = bowlingSquad[(prevIdx + 1) % bowlingSquad.length];
    if (nextBowler === lastBowler) nextBowler = bowlingSquad[(prevIdx + 2) % bowlingSquad.length];
  }

  return { striker, nonStriker, bowler: nextBowler };
}

export class MatchRoom extends DurableObject<Env> {
  private static readonly IDLE_GRACE_MS = 90_000;
  private sql: SqlStorage;
  private paused = false;
  private intervalMs = 2800;
  private nextSeq = 1;
  private lastActivityAt = Date.now();
  private alarmScheduled = false;
  private cachedCycle: number | null = null;
  private cachedCycleBalls: BallEvent[] = [];
  private cachedMatchJson: string | null = null;
  private cachedCompactBallsJson: string | null = null;
  private cachedChatJson: string | null = null;
  private cachedLeaderboardJson: string | null = null;
  private socketLastSeq = new WeakMap<WebSocket, number>();
  private chatBuckets = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.intervalMs = Math.max(250, Number(env.SIM_INTERVAL_MS || '2800'));

    ctx.blockConcurrencyWhile(async () => {
      this.initTables();
      await this.seedDefaults();

      // Purge any historical chat messages flagged by moderation rules
      const chatRows = this.sql.exec<{ id: number; text: string }>('SELECT id, text FROM chat_messages').toArray();
      for (const cr of chatRows) {
        if (!checkDeterministicModeration(cr.text).allowed) {
          this.sql.exec('DELETE FROM chat_messages WHERE id = ?', cr.id);
        }
      }

      // Normalize any legacy ball commentary with mismatched over prefix or run-out wording
      const storedBalls = this.sql.exec('SELECT * FROM balls WHERE match_id = ?', 'demo').toArray();
      for (const row of storedBalls) {
        const b = this.mapBallRow(row);
        const expectedPrefix = `${Math.max(0, b.over - 1)}.${b.ballInOver} `;
        const staleRunOut =
          b.wicketType === 'run_out' &&
          (b.commentary.includes('strikes') || b.commentary.includes('is direct hit'));
        const wrongOverPrefix = !b.commentary.startsWith(expectedPrefix) && /^\d+\.\d+\s/.test(b.commentary);
        if (staleRunOut || wrongOverPrefix) {
          const fixed = buildDeterministicCommentary(b);
          this.sql.exec('UPDATE balls SET commentary = ? WHERE id = ?', fixed, b.id);
        }
      }

      const maxSeqRow = this.sql.exec<{ m: number | null }>('SELECT MAX(seq) AS m FROM balls').one();
      const matchRow = this.sql.exec<{ next_seq: number }>('SELECT next_seq FROM matches WHERE id = ?', 'demo').one();
      this.nextSeq = Math.max(matchRow.next_seq, (maxSeqRow.m ?? 0) + 1);

      // Seed 3 initial balls if fresh DB so first visitor sees live scoreboard immediately
      if ((maxSeqRow.m ?? 0) === 0) {
        for (let i = 0; i < 3; i++) {
          await this.bowlNextBall(undefined, false);
        }
      }

      const existingAlarm = await ctx.storage.getAlarm();
      if (existingAlarm !== null) {
        this.alarmScheduled = true;
      } else if (ctx.getWebSockets().length > 0) {
        await ctx.storage.setAlarm(Date.now() + this.intervalMs);
        this.alarmScheduled = true;
      }
    });
  }

  private get jwtSecret(): string {
    return this.env.JWT_SECRET || 'krikbuzz-prod-jwt-secret-default';
  }

  private get llmConfig(): LlmConfig {
    return {
      provider: (this.env.LLM_PROVIDER || 'fallback').toLowerCase(),
      apiKey: this.env.LLM_API_KEY || '',
      model: this.env.LLM_MODEL || '',
    };
  }

  private initTables(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'fan',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        team_home TEXT NOT NULL,
        team_away TEXT NOT NULL,
        team_home_short TEXT NOT NULL,
        team_away_short TEXT NOT NULL,
        toss_winner TEXT NOT NULL,
        toss_decision TEXT NOT NULL,
        overs_per_innings INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'live',
        current_innings INTEGER NOT NULL DEFAULT 1,
        current_cycle INTEGER NOT NULL DEFAULT 1,
        next_seq INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS balls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        innings INTEGER NOT NULL,
        over INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        legal_ball INTEGER NOT NULL,
        runs INTEGER NOT NULL,
        total_ball_runs INTEGER NOT NULL,
        extra_type TEXT NOT NULL,
        extra_runs INTEGER NOT NULL,
        wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        batter TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        commentary TEXT NOT NULL,
        scoreboard_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls (match_id, cycle, seq);
      CREATE TABLE IF NOT EXISTS predictions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        user_id TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over INTEGER NOT NULL,
        bucket TEXT NOT NULL,
        points INTEGER,
        actual_runs INTEGER,
        outcome TEXT,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (match_id, cycle, user_id, innings, over)
      );
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS innings_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        total_runs INTEGER NOT NULL,
        wickets INTEGER NOT NULL,
        overs TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (match_id, cycle, innings)
      );
    `);
  }

  private async seedDefaults(): Promise<void> {
    const adminEmail = (this.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase();
    const adminPassword = this.env.ADMIN_PASSWORD || 'AdminPass123!';
    const adminName = this.env.ADMIN_NAME || 'Match Referee';

    const existingAdmin = this.sql.exec<{ id: string }>('SELECT id FROM users WHERE email = ?', adminEmail).toArray();
    if (existingAdmin.length === 0) {
      const hash = await hashPassword(adminPassword);
      this.sql.exec(
        'INSERT INTO users (id, email, password_hash, name, role) VALUES (?, ?, ?, ?, ?)',
        crypto.randomUUID(),
        adminEmail,
        hash,
        adminName,
        'admin',
      );
    }

    const existingFan = this.sql.exec<{ id: string }>('SELECT id FROM users WHERE email = ?', 'fan@krikbuzz.live').toArray();
    if (existingFan.length === 0) {
      const fanHash = await hashPassword('FanPass123!');
      this.sql.exec(
        'INSERT INTO users (id, email, password_hash, name, role) VALUES (?, ?, ?, ?, ?)',
        crypto.randomUUID(),
        'fan@krikbuzz.live',
        fanHash,
        'Demo Fan',
        'fan',
      );
    }

    const overs = Math.max(2, Number(this.env.DEMO_OVERS_PER_INNINGS || '5'));
    this.sql.exec(
      `INSERT OR IGNORE INTO matches (
        id, title, team_home, team_away, team_home_short, team_away_short,
        toss_winner, toss_decision, overs_per_innings, status, current_innings, current_cycle, next_seq
      ) VALUES ('demo', 'India vs Australia — T5 Live Series', 'India', 'Australia', 'IND', 'AUS', 'India', 'bat', ?, 'live', 1, 1, 1)`,
      overs,
    );
  }

  private getMatchMeta(matchId: string): MatchMeta | null {
    const rows = this.sql
      .exec<{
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
      }>('SELECT * FROM matches WHERE id = ?', matchId)
      .toArray();
    if (rows.length === 0) return null;
    const r = rows[0];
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

  private mapBallRow(r: Record<string, unknown>): BallEvent {
    return {
      id: Number(r.id),
      matchId: String(r.match_id),
      seq: Number(r.seq),
      cycle: Number(r.cycle),
      innings: Number(r.innings),
      over: Number(r.over),
      ballInOver: Number(r.ball_in_over),
      legalBall: Boolean(r.legal_ball),
      runs: Number(r.runs),
      totalBallRuns: Number(r.total_ball_runs),
      extraType: r.extra_type as ExtraType,
      extraRuns: Number(r.extra_runs),
      wicket: Boolean(r.wicket),
      wicketType: (r.wicket_type as WicketType) ?? null,
      dismissedBatter: (r.dismissed_batter as string | null) ?? null,
      batter: String(r.batter),
      nonStriker: String(r.non_striker),
      bowler: String(r.bowler),
      commentary: String(r.commentary),
      scoreboard: JSON.parse(String(r.scoreboard_json)),
      createdAt: String(r.created_at),
    };
  }

  private getCycleBalls(matchId: string, cycle: number): BallEvent[] {
    if (matchId === 'demo' && this.cachedCycle === cycle && this.cachedCycleBalls.length > 0) {
      return this.cachedCycleBalls;
    }
    const rows = this.sql
      .exec('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC', matchId, cycle)
      .toArray();
    const mapped = rows.map((r) => this.mapBallRow(r));
    if (matchId === 'demo') {
      this.cachedCycle = cycle;
      this.cachedCycleBalls = mapped;
    }
    return mapped;
  }

  private getBallsSince(matchId: string, sinceSeq: number): BallEvent[] {
    if (
      matchId === 'demo' &&
      this.cachedCycleBalls.length > 0 &&
      sinceSeq >= this.cachedCycleBalls[0].seq - 1
    ) {
      return this.cachedCycleBalls.filter((b) => b.seq > sinceSeq);
    }
    const rows = this.sql
      .exec('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC', matchId, sinceSeq)
      .toArray();
    return rows.map((r) => this.mapBallRow(r));
  }

  private async touchMatchActivity(bowlCatchUpIfSleeping = false): Promise<void> {
    this.lastActivityAt = Date.now();
    if (this.paused || this.alarmScheduled) return;
    this.alarmScheduled = true;
    try {
      if (bowlCatchUpIfSleeping) {
        await this.bowlNextBall(undefined, true);
      }
      await this.ctx.storage.setAlarm(Date.now() + this.intervalMs);
    } catch (err) {
      this.alarmScheduled = false;
      throw err;
    }
  }

  private getLeaderboard(matchId: string): LeaderboardEntry[] {
    const rows = this.sql
      .exec<{
        user_id: string;
        name: string;
        total_points: number;
        predictions_count: number;
        exact_hits: number;
        near_hits: number;
      }>(
        `SELECT
           u.id AS user_id,
           u.name,
           COALESCE(SUM(p.points), 0) AS total_points,
           SUM(CASE WHEN p.resolved = 1 THEN 1 ELSE 0 END) AS predictions_count,
           SUM(CASE WHEN p.outcome = 'exact' THEN 1 ELSE 0 END) AS exact_hits,
           SUM(CASE WHEN p.outcome = 'adjacent' THEN 1 ELSE 0 END) AS near_hits
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = ?
         GROUP BY u.id, u.name
         ORDER BY total_points DESC, exact_hits DESC, u.name ASC
         LIMIT 50`,
        matchId,
      )
      .toArray();

    return rows.map((row) => {
      const count = Number(row.predictions_count || 0);
      const exact = Number(row.exact_hits || 0);
      const near = Number(row.near_hits || 0);
      const accuracy = count > 0 ? Math.round(((exact + near * 0.5) / count) * 100) : 0;
      return {
        userId: row.user_id,
        name: row.name,
        totalPoints: Number(row.total_points || 0),
        predictionsCount: count,
        exactHits: exact,
        nearHits: near,
        accuracy,
      };
    });
  }

  private broadcast(event: WsEvent): void {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) return;
    const payload = JSON.stringify(event);

    for (const ws of sockets) {
      try {
        if (event.type === 'ball') {
          let lastSeq = this.socketLastSeq.get(ws);
          if (lastSeq === undefined) {
            const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { lastSentSeq: 0 };
            lastSeq = att.lastSentSeq;
          }
          if (event.seq <= lastSeq) continue;
          this.socketLastSeq.set(ws, event.seq);
        }
        ws.send(payload);
      } catch {
        // Ignore closed sockets
      }
    }
  }

  async alarm(): Promise<void> {
    if (this.paused) {
      this.alarmScheduled = false;
      return;
    }
    const hasViewers = this.ctx.getWebSockets().length > 0;
    const recentlyActive = Date.now() - this.lastActivityAt < MatchRoom.IDLE_GRACE_MS;
    if (!hasViewers && !recentlyActive) {
      this.alarmScheduled = false;
      return;
    }
    await this.bowlNextBall(undefined, true);
    await this.ctx.storage.setAlarm(Date.now() + this.intervalMs);
    this.alarmScheduled = true;
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    this.lastActivityAt = Date.now();
    try {
      const msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as { type?: string };
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      }
    } catch {
      // Ignore non-JSON pings
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
  }

  private async bowlNextBall(forced?: ForcedDeliveryType, allowBroadcast = true): Promise<BallEvent | null> {
    const meta = this.getMatchMeta('demo');
    if (!meta) return null;

    if (meta.status === 'completed') {
      const nextCycle = meta.currentCycle + 1;
      this.sql.exec(
        "UPDATE matches SET current_cycle = ?, current_innings = 1, status = 'live', next_seq = ? WHERE id = 'demo'",
        nextCycle,
        this.nextSeq,
      );
      if (nextCycle > 2) {
        this.sql.exec("DELETE FROM balls WHERE match_id = 'demo' AND cycle < ?", nextCycle - 1);
      }
      meta.currentCycle = nextCycle;
      meta.currentInnings = 1;
      meta.status = 'live';
      this.cachedCycle = nextCycle;
      this.cachedCycleBalls = [];
      this.cachedMatchJson = null;
      this.cachedCompactBallsJson = null;
    }

    const cycleBalls = this.getCycleBalls('demo', meta.currentCycle);
    const innBalls = cycleBalls.filter((b) => b.innings === meta.currentInnings);
    const crease = deriveCreaseState(meta, meta.currentInnings, innBalls);

    const legalBallsBefore = innBalls.filter((b) => b.legalBall).length;
    const outcome = sampleDelivery(forced);
    const legalBall = isLegalDelivery(outcome.extraType);
    const over = Math.floor(legalBallsBefore / 6) + 1;
    const ballInOver = legalBall ? (legalBallsBefore % 6) + 1 : legalBallsBefore % 6;
    const totalBallRuns = outcome.runs + outcome.extraRuns;
    const dismissedBatter = outcome.wicket ? crease.striker : null;
    const seq = this.nextSeq++;
    const nowIso = new Date().toISOString();

    const draftBall: BallEvent = {
      matchId: 'demo',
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
      createdAt: nowIso,
    };

    const allAfter = [...cycleBalls, draftBall];
    const factsAfter = computeMatchFacts(meta, allAfter);
    const innAfter = factsAfter.innings.find((i) => i.innings === meta.currentInnings)!;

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
      if (ran % 2 === 1) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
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

    draftBall.scoreboard = buildScoreboardSnapshot(
      metaForSnapshot,
      factsAfter,
      allAfter,
      nextStriker,
      nextNonStriker,
      crease.bowler,
    );
    draftBall.commentary = buildDeterministicCommentary(draftBall);

    const ins = this.sql
      .exec<{ id: number }>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
           runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
           dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
        'demo',
        draftBall.seq,
        draftBall.cycle,
        draftBall.innings,
        draftBall.over,
        draftBall.ballInOver,
        draftBall.legalBall ? 1 : 0,
        draftBall.runs,
        draftBall.totalBallRuns,
        draftBall.extraType,
        draftBall.extraRuns,
        draftBall.wicket ? 1 : 0,
        draftBall.wicketType,
        draftBall.dismissedBatter,
        draftBall.batter,
        draftBall.nonStriker,
        draftBall.bowler,
        draftBall.commentary,
        JSON.stringify(draftBall.scoreboard),
        draftBall.createdAt,
      )
      .one();
    draftBall.id = ins.id;

    if (this.cachedCycle === meta.currentCycle) {
      this.cachedCycleBalls = [...this.cachedCycleBalls, draftBall];
    } else {
      this.cachedCycle = meta.currentCycle;
      this.cachedCycleBalls = allAfter;
    }
    this.cachedMatchJson = null;
    this.cachedCompactBallsJson = null;

    if (allowBroadcast) {
      this.broadcast({ type: 'ball', seq: draftBall.seq, emittedAt: Date.now(), ball: draftBall });

      if (draftBall.wicket) {
        this.broadcast({
          type: 'wicket_alert',
          seq: draftBall.seq,
          matchId: 'demo',
          batter: draftBall.dismissedBatter ?? draftBall.batter,
          bowler: draftBall.bowler,
          wicketType: draftBall.wicketType,
          score: `${draftBall.scoreboard.battingTeam} ${draftBall.scoreboard.runs}/${draftBall.scoreboard.wickets}`,
          overs: draftBall.scoreboard.overs,
        });
      }

      // Async AI commentary only when fans are watching (preserves LLM quota when idle)
      if (this.ctx.getWebSockets().length > 0 && this.llmConfig.apiKey && this.llmConfig.provider !== 'fallback') {
        this.ctx.waitUntil(
          (async () => {
            const aiLine = await generateBallCommentary(this.llmConfig, draftBall);
            if (aiLine && aiLine !== draftBall.commentary) {
              draftBall.commentary = aiLine;
              this.cachedMatchJson = null;
              this.cachedCompactBallsJson = null;
              this.sql.exec("UPDATE balls SET commentary = ? WHERE match_id = 'demo' AND seq = ?", aiLine, draftBall.seq);
              this.broadcast({ type: 'commentary', seq: draftBall.seq, matchId: 'demo', commentary: aiLine });
            }
          })(),
        );
      }
    }

    const overCompleted = draftBall.legalBall && innAfter.legalBalls % 6 === 0;
    if (overCompleted || inningsEnded) {
      const sumRow = this.sql
        .exec<{ total_runs: number }>(
          "SELECT COALESCE(SUM(total_ball_runs), 0) AS total_runs FROM balls WHERE match_id = 'demo' AND cycle = ? AND innings = ? AND over = ?",
          meta.currentCycle,
          draftBall.innings,
          draftBall.over,
        )
        .one();
      const actualRuns = Number(sumRow.total_runs || 0);
      const pending = this.sql
        .exec<{ id: number; bucket: PredictionBucket }>(
          "SELECT id, bucket FROM predictions WHERE match_id = 'demo' AND cycle = ? AND innings = ? AND over = ? AND resolved = 0",
          meta.currentCycle,
          draftBall.innings,
          draftBall.over,
        )
        .toArray();

      for (const pred of pending) {
        const scored = scorePredictionBucket(actualRuns, pred.bucket);
        this.sql.exec(
          'UPDATE predictions SET points = ?, actual_runs = ?, outcome = ?, resolved = 1 WHERE id = ?',
          scored.points,
          actualRuns,
          scored.outcome,
          pred.id,
        );
      }

      this.cachedLeaderboardJson = null;
      if (allowBroadcast) {
        const lb = this.getLeaderboard('demo');
        this.cachedLeaderboardJson = JSON.stringify({ leaderboard: lb });
        this.broadcast({
          type: 'leaderboard',
          matchId: 'demo',
          leaderboard: lb,
          resolvedOver: { innings: draftBall.innings, over: draftBall.over, actualRuns },
        });
      }
    }

    if (inningsEnded) {
      const highlights = await generateInningsSummary(this.llmConfig, innAfter);
      const sumCreatedAt = new Date().toISOString();
      this.sql.exec(
        `INSERT INTO innings_summaries (
           match_id, cycle, innings, batting_team, total_runs, wickets, overs, highlights_json, created_at
         ) VALUES ('demo', ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (match_id, cycle, innings) DO UPDATE SET highlights_json = excluded.highlights_json`,
        meta.currentCycle,
        innAfter.innings,
        innAfter.battingTeam,
        innAfter.runs,
        innAfter.wickets,
        innAfter.overs,
        JSON.stringify(highlights),
        sumCreatedAt,
      );

      if (allowBroadcast) {
        this.broadcast({
          type: 'innings_summary',
          matchId: 'demo',
          summary: {
            matchId: 'demo',
            cycle: meta.currentCycle,
            innings: innAfter.innings,
            battingTeam: innAfter.battingTeam,
            totalRuns: innAfter.runs,
            wickets: innAfter.wickets,
            overs: innAfter.overs,
            highlights,
            createdAt: sumCreatedAt,
          },
        });
      }

      if (meta.currentInnings === 1) {
        this.sql.exec("UPDATE matches SET current_innings = 2, next_seq = ? WHERE id = 'demo'", this.nextSeq);
      } else {
        this.sql.exec("UPDATE matches SET status = 'completed', next_seq = ? WHERE id = 'demo'", this.nextSeq);
      }
    }

    return draftBall;
  }

  private async authenticate(request: Request): Promise<AuthUser | null> {
    const token = extractBearer(request);
    if (!token) return null;
    return verifyJwt(token, this.jwtSecret);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return jsonResponse({}, 204);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // WebSocket upgrade
    if (path === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
      }
      const matchId = url.searchParams.get('matchId') || 'demo';
      const rawSince = Number(url.searchParams.get('since') ?? '0');
      const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;
      await this.touchMatchActivity(false);

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);

      let lastSentSeq = since;
      const missed = this.getBallsSince(matchId, since);
      for (const ball of missed) {
        if (ball.seq <= lastSentSeq) continue;
        lastSentSeq = ball.seq;
        server.send(JSON.stringify({ type: 'ball', seq: ball.seq, emittedAt: Date.now(), ball } satisfies WsEvent));
      }
      server.serializeAttachment({ lastSentSeq } satisfies WsAttachment);
      this.socketLastSeq.set(server, lastSentSeq);

      return new Response(null, { status: 101, webSocket: client });
    }

    if (path === '/api/health' && (request.method === 'GET' || request.method === 'HEAD')) {
      return request.method === 'HEAD'
        ? new Response(null, {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Headers': 'Content-Type, Authorization',
              'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
            },
          })
        : jsonResponse({ status: 'ok' });
    }

    if (path === '/api/auth/signup' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { email?: string; password?: string; name?: string } | null;
      const email = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!email.includes('@') || password.length < 6 || password.length > 128 || name.length < 1 || name.length > 60) {
        return jsonResponse({ error: 'Invalid signup payload' }, 400);
      }
      const existing = this.sql.exec('SELECT id FROM users WHERE email = ?', email).toArray();
      if (existing.length > 0) {
        return jsonResponse({ error: 'An account with this email already exists' }, 409);
      }
      const id = crypto.randomUUID();
      const hash = await hashPassword(password);
      this.sql.exec('INSERT INTO users (id, email, password_hash, name, role) VALUES (?, ?, ?, ?, ?)', id, email, hash, name, 'fan');
      const user: AuthUser = { id, email, name, role: 'fan' };
      const token = await signJwt(user, this.jwtSecret);
      return jsonResponse({ token, user }, 201);
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
      const email = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!email || !password) return jsonResponse({ error: 'Invalid login payload' }, 400);

      const rows = this.sql
        .exec<{ id: string; email: string; password_hash: string; name: string; role: 'fan' | 'admin' }>(
          'SELECT id, email, password_hash, name, role FROM users WHERE email = ?',
          email,
        )
        .toArray();
      if (rows.length === 0) return jsonResponse({ error: 'Invalid email or password' }, 401);
      const row = rows[0];
      const ok = await verifyPassword(password, row.password_hash);
      if (!ok) return jsonResponse({ error: 'Invalid email or password' }, 401);

      const user: AuthUser = { id: row.id, email: row.email, name: row.name, role: row.role };
      const token = await signJwt(user, this.jwtSecret);
      return jsonResponse({ token, user }, 200);
    }

    if (path === '/api/matches' && request.method === 'GET') {
      const wasSleeping = !this.paused && !this.alarmScheduled;
      await this.touchMatchActivity(wasSleeping);
      if (this.cachedMatchJson) {
        return rawJsonResponse(this.cachedMatchJson);
      }
      const meta = this.getMatchMeta('demo');
      if (!meta) return jsonResponse({ matches: [] });
      const cycleBalls = this.getCycleBalls(meta.id, meta.currentCycle);
      const facts = computeMatchFacts(meta, cycleBalls);
      const currentInn = facts.innings.find((i) => i.innings === meta.currentInnings) ?? facts.innings[0];
      const latestBall = cycleBalls[cycleBalls.length - 1];
      const { battingTeam } = getTeamsForInnings(meta, meta.currentInnings);
      const defaultBatSquad = battingTeam === meta.teamHome ? INDIA_SQUAD : AUSTRALIA_SQUAD;
      const defaultBowlSquad = battingTeam === meta.teamHome ? AUSTRALIA_BOWLERS : INDIA_BOWLERS;
      const scoreboard =
        latestBall && latestBall.innings === meta.currentInnings
          ? latestBall.scoreboard
          : buildScoreboardSnapshot(meta, facts, cycleBalls, defaultBatSquad[0], defaultBatSquad[1], defaultBowlSquad[0]);

      const summaries = this.sql
        .exec<{
          innings: number;
          batting_team: string;
          total_runs: number;
          wickets: number;
          overs: string;
          highlights_json: string;
          created_at: string;
        }>(
          'SELECT innings, batting_team, total_runs, wickets, overs, highlights_json, created_at FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC',
          meta.id,
          meta.currentCycle,
        )
        .toArray();

      this.cachedMatchJson = JSON.stringify({
        matches: [
          {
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
            inningsSummaries: summaries.map((s) => ({
              matchId: meta.id,
              cycle: meta.currentCycle,
              innings: s.innings,
              battingTeam: s.batting_team,
              totalRuns: s.total_runs,
              wickets: s.wickets,
              overs: s.overs,
              highlights: JSON.parse(s.highlights_json),
              createdAt: s.created_at,
            })),
          },
        ],
      });

      return rawJsonResponse(this.cachedMatchJson);
    }

    const matchRoute = path.match(/^\/api\/matches\/([^/]+)\/([a-z]+)$/);
    if (!matchRoute) {
      return jsonResponse({ error: 'Not found' }, 404);
    }
    const [, matchId, subresource] = matchRoute;
    const meta = this.getMatchMeta(matchId);
    if (!meta) return jsonResponse({ error: 'Match not found' }, 404);

    if (subresource === 'balls' && request.method === 'GET') {
      const wasSleeping = !this.paused && !this.alarmScheduled;
      await this.touchMatchActivity(wasSleeping);
      const rawSince = Number(url.searchParams.get('since') ?? '0');
      const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;
      const compact = url.searchParams.get('compact') === '1';
      if (compact && since === 0 && matchId === 'demo') {
        if (!this.cachedCompactBallsJson) {
          const cycleBalls = this.getCycleBalls(matchId, meta.currentCycle);
          this.cachedCompactBallsJson = JSON.stringify({ balls: buildCompactBalls(cycleBalls) });
        }
        return rawJsonResponse(this.cachedCompactBallsJson);
      }
      return jsonResponse({ balls: this.getBallsSince(matchId, since) });
    }

    if (subresource === 'leaderboard' && request.method === 'GET') {
      if (matchId === 'demo' && this.cachedLeaderboardJson) {
        return rawJsonResponse(this.cachedLeaderboardJson);
      }
      const json = JSON.stringify({ leaderboard: this.getLeaderboard(matchId) });
      if (matchId === 'demo') this.cachedLeaderboardJson = json;
      return rawJsonResponse(json);
    }

    if (subresource === 'predictions' && request.method === 'GET') {
      const user = await this.authenticate(request);
      if (!user) return jsonResponse({ error: 'Authentication required' }, 401);
      const rows = this.sql
        .exec<{
          id: number;
          match_id: string;
          user_id: string;
          innings: number;
          over: number;
          bucket: PredictionBucket;
          points: number | null;
          actual_runs: number | null;
          outcome: 'exact' | 'adjacent' | 'miss' | null;
          resolved: number;
          created_at: string;
        }>(
          `SELECT p.id, p.match_id, p.user_id, p.innings, p.over, p.bucket,
                  p.points, p.actual_runs, p.outcome, p.resolved, p.created_at
           FROM predictions p
           JOIN matches m ON m.id = p.match_id
           WHERE p.match_id = ? AND p.user_id = ? AND p.cycle = m.current_cycle
           ORDER BY p.innings DESC, p.over DESC`,
          matchId,
          user.id,
        )
        .toArray();
      return jsonResponse({
        predictions: rows.map((r) => ({
          id: r.id,
          matchId: r.match_id,
          userId: r.user_id,
          innings: r.innings,
          over: r.over,
          bucket: r.bucket,
          points: r.points,
          actualRuns: r.actual_runs,
          outcome: r.outcome,
          resolved: Boolean(r.resolved),
          createdAt: r.created_at,
        })) satisfies PredictionRecord[],
      });
    }

    if (subresource === 'predictions' && request.method === 'POST') {
      const user = await this.authenticate(request);
      if (!user) return jsonResponse({ error: 'Authentication required' }, 401);
      const body = (await request.json().catch(() => null)) as { innings?: number; over?: number; bucket?: PredictionBucket } | null;
      const innings = Number(body?.innings);
      const over = Number(body?.over);
      const bucket = body?.bucket;
      if (!Number.isInteger(innings) || innings < 1 || innings > 2 || !Number.isInteger(over) || over < 1 || over > 50 || (bucket !== '0-5' && bucket !== '6-10' && bucket !== '11+')) {
        return jsonResponse({ error: 'Invalid prediction payload' }, 400);
      }
      if (over < 1 || over > meta.oversPerInnings) {
        return jsonResponse({ error: `Over must be between 1 and ${meta.oversPerInnings}` }, 409);
      }
      if (innings < meta.currentInnings) {
        return jsonResponse({ error: `Innings ${innings} has already finished` }, 409);
      }

      const started = this.sql
        .exec<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ?',
          matchId,
          meta.currentCycle,
          innings,
          over,
        )
        .one();
      if (started.cnt > 0) {
        return jsonResponse({ error: `Predictions for Innings ${innings}, Over ${over} are locked because the over has already started` }, 409);
      }

      const dup = this.sql
        .exec('SELECT id FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? AND innings = ? AND over = ?', matchId, meta.currentCycle, user.id, innings, over)
        .toArray();
      if (dup.length > 0) {
        return jsonResponse({ error: `You already submitted a prediction for Innings ${innings}, Over ${over}` }, 409);
      }

      const ins = this.sql
        .exec<{
          id: number;
          created_at: string;
        }>(
          'INSERT INTO predictions (match_id, cycle, user_id, innings, over, bucket) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, created_at',
          matchId,
          meta.currentCycle,
          user.id,
          innings,
          over,
          bucket,
        )
        .one();

      return jsonResponse(
        {
          prediction: {
            id: ins.id,
            matchId,
            userId: user.id,
            innings,
            over,
            bucket,
            points: null,
            actualRuns: null,
            outcome: null,
            resolved: false,
            createdAt: ins.created_at,
          },
        },
        201,
      );
    }

    if (subresource === 'chat' && request.method === 'GET') {
      if (matchId === 'demo' && this.cachedChatJson) {
        return rawJsonResponse(this.cachedChatJson);
      }
      const rows = this.sql
        .exec<{ id: number; match_id: string; user_id: string; user_name: string; text: string; created_at: string }>(
          'SELECT id, match_id, user_id, user_name, text, created_at FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 60',
          matchId,
        )
        .toArray();
      const cleanRows = rows.filter((r) => checkDeterministicModeration(r.text).allowed);
      const json = JSON.stringify({
        messages: cleanRows.reverse().map((r) => ({
          id: r.id,
          matchId: r.match_id,
          userId: r.user_id,
          userName: r.user_name,
          text: r.text,
          createdAt: r.created_at,
        })) satisfies ChatMessage[],
      });
      if (matchId === 'demo') this.cachedChatJson = json;
      return rawJsonResponse(json);
    }

    if (subresource === 'chat' && request.method === 'POST') {
      const user = await this.authenticate(request);
      if (!user) return jsonResponse({ error: 'Authentication required' }, 401);
      const body = (await request.json().catch(() => null)) as { text?: string } | null;
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 400) {
        return jsonResponse({ error: 'Message text is required (1-400 characters)' }, 400);
      }

      const now = Date.now();
      const cutoff = now - 10_000;
      const rlKey = `${matchId}:${user.id}`;
      const active = (this.chatBuckets.get(rlKey) ?? []).filter((ts) => ts > cutoff);
      if (active.length >= 5) {
        this.chatBuckets.set(rlKey, active);
        const retryAfterSec = Math.ceil(Math.max(1000, active[0] + 10_000 - now) / 1000);
        return jsonResponse(
          { error: 'Rate limit exceeded: max 5 messages per 10 seconds', retryAfterSec },
          429,
          { 'Retry-After': String(retryAfterSec) },
        );
      }
      active.push(now);
      this.chatBuckets.set(rlKey, active);

      const mod = await moderateChatMessage(this.llmConfig, text);
      if (!mod.allowed) {
        return jsonResponse({ error: 'Message blocked by moderation', reason: mod.reason || 'Inappropriate content' }, 422);
      }

      const createdAt = new Date().toISOString();
      const ins = this.sql
        .exec<{ id: number }>(
          'INSERT INTO chat_messages (match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
          matchId,
          user.id,
          user.name,
          text,
          createdAt,
        )
        .one();
      if (ins.id % 50 === 0) {
        this.sql.exec('DELETE FROM chat_messages WHERE match_id = ? AND id <= ?', matchId, ins.id - 200);
      }
      const message: ChatMessage = {
        id: ins.id,
        matchId,
        userId: user.id,
        userName: user.name,
        text,
        createdAt,
      };
      this.cachedChatJson = null;
      this.broadcast({ type: 'chat', matchId, message });
      return jsonResponse({ message }, 201);
    }

    if (subresource === 'ask' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { question?: string } | null;
      const question = typeof body?.question === 'string' ? body.question.trim() : '';
      if (!question || question.length > 400) {
        return jsonResponse({ error: 'Question is required' }, 400);
      }
      const cycleBalls = this.getCycleBalls(matchId, meta.currentCycle);
      const facts = computeMatchFacts(meta, cycleBalls);
      const answer = await answerMatchQuestion(this.llmConfig, facts, question);
      return jsonResponse({ answer });
    }

    if (subresource === 'simulate' && request.method === 'POST') {
      const user = await this.authenticate(request);
      if (!user) return jsonResponse({ error: 'Authentication required' }, 401);
      if (user.role !== 'admin') return jsonResponse({ error: 'Requires admin role' }, 403);

      const body = (await request.json().catch(() => ({}))) as {
        action?: 'ball' | 'pause' | 'resume' | 'speed';
        event?: ForcedDeliveryType;
        intervalMs?: number;
      };

      if (typeof body.intervalMs === 'number' && Number.isFinite(body.intervalMs)) {
        this.intervalMs = Math.max(250, Math.min(30_000, Math.floor(body.intervalMs)));
      }
      if (body.action === 'pause') {
        this.paused = true;
        this.alarmScheduled = false;
        await this.ctx.storage.deleteAlarm();
        return jsonResponse({ status: 'paused', simulator: { running: false, paused: true, intervalMs: this.intervalMs } });
      }
      if (body.action === 'resume') {
        this.paused = false;
        this.lastActivityAt = Date.now();
        this.alarmScheduled = true;
        await this.ctx.storage.setAlarm(Date.now() + this.intervalMs);
        return jsonResponse({ status: 'running', simulator: { running: true, paused: false, intervalMs: this.intervalMs } });
      }
      if (body.action === 'speed') {
        return jsonResponse({ status: 'updated', simulator: { running: !this.paused, paused: this.paused, intervalMs: this.intervalMs } });
      }

      await this.touchMatchActivity(false);
      const ball = await this.bowlNextBall(body.event, true);
      return jsonResponse({
        status: 'simulated',
        ball,
        simulator: { running: !this.paused, paused: this.paused, intervalMs: this.intervalMs },
      });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws') {
      const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName('demo'));
      return stub.fetch(request);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    const webOrigin = env.WEB_ORIGIN || 'https://krikbuzz-live-web-avinash-d50c.vercel.app';
    const isImmutableAsset = url.pathname.startsWith('/assets/');
    const canEdgeCache = request.method === 'GET' || request.method === 'HEAD';

    if (canEdgeCache) {
      const edgeCache = (caches as unknown as { default: Cache }).default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        return request.method === 'HEAD'
          ? new Response(null, { status: cached.status, headers: cached.headers })
          : cached;
      }

      const fetchOrigin = async (): Promise<Response> => {
        const targetUrl = `${webOrigin}${url.pathname}${url.search}`;
        let res = await fetch(targetUrl, { method: 'GET' });
        if (res.status === 404 && !url.pathname.includes('.')) {
          res = await fetch(`${webOrigin}/index.html`, { method: 'GET' });
        }
        return res;
      };

      const res = await fetchOrigin();
      if (res.status === 200) {
        const headers = new Headers(res.headers);
        headers.set(
          'Cache-Control',
          isImmutableAsset
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=0, s-maxage=15, stale-while-revalidate=300',
        );
        const cacheable = new Response(res.body, { status: 200, headers });
        ctx.waitUntil(edgeCache.put(cacheKey, cacheable.clone()));
        return request.method === 'HEAD'
          ? new Response(null, { status: 200, headers })
          : cacheable;
      }
      return res;
    }

    const targetUrl = `${webOrigin}${url.pathname}${url.search}`;
    const res = await fetch(targetUrl, { method: request.method });
    if (res.status === 404 && !url.pathname.includes('.')) {
      return fetch(`${webOrigin}/index.html`);
    }
    return res;
  },
};
