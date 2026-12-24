import { Pool, type PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { config } from './config.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface DbAdapter extends DbClient {
  withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly driver: 'postgres' | 'pglite';
}

class PgAdapter implements DbAdapter {
  readonly driver = 'postgres' as const;
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.pool.query(sql, params);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }

  async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const tx: DbClient = {
        query: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
          const res = await client.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
        },
      };
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class PGliteAdapter implements DbAdapter {
  readonly driver = 'pglite' as const;
  private pg: PGlite;

  constructor(dataDir?: string) {
    if (dataDir && dataDir !== 'memory') {
      mkdirSync(dataDir, { recursive: true });
      this.pg = new PGlite(dataDir);
    } else {
      this.pg = new PGlite();
    }
  }

  async init(): Promise<void> {
    await this.pg.waitReady;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.pg.query<T>(sql, params);
    return {
      rows: res.rows,
      rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
    };
  }

  async withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      const wrapper: DbClient = {
        query: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
          const res = await tx.query<R>(sql, params);
          return {
            rows: res.rows,
            rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
          };
        },
      };
      return fn(wrapper);
    });
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}

let dbInstance: DbAdapter | null = null;

export async function getDb(): Promise<DbAdapter> {
  if (dbInstance) return dbInstance;
  if (config.databaseUrl) {
    const pg = new PgAdapter(config.databaseUrl);
    dbInstance = pg;
  } else {
    const lite = new PGliteAdapter(config.pgliteDataDir);
    await lite.init();
    dbInstance = lite;
  }
  await initSchema(dbInstance);
  return dbInstance;
}

export async function createTestDb(dataDir?: string): Promise<DbAdapter> {
  const lite = new PGliteAdapter(dataDir ?? 'memory');
  await lite.init();
  await initSchema(lite);
  return lite;
}

export async function initSchema(db: DbAdapter): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_home TEXT NOT NULL,
      team_away TEXT NOT NULL,
      team_home_short TEXT NOT NULL,
      team_away_short TEXT NOT NULL,
      toss_winner TEXT NOT NULL,
      toss_decision TEXT NOT NULL,
      overs_per_innings INT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      current_innings INT NOT NULL DEFAULT 1,
      current_cycle INT NOT NULL DEFAULT 1,
      next_seq INT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS balls (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INT NOT NULL,
      cycle INT NOT NULL DEFAULT 1,
      innings INT NOT NULL,
      over INT NOT NULL,
      ball_in_over INT NOT NULL,
      legal_ball BOOLEAN NOT NULL,
      runs INT NOT NULL,
      total_ball_runs INT NOT NULL,
      extra_type TEXT NOT NULL,
      extra_runs INT NOT NULL,
      wicket BOOLEAN NOT NULL,
      wicket_type TEXT,
      dismissed_batter TEXT,
      batter TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      commentary TEXT NOT NULL,
      scoreboard_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (match_id, seq)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq)`,
    `CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls (match_id, cycle, seq)`,
    `CREATE TABLE IF NOT EXISTS predictions (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INT NOT NULL DEFAULT 1,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      innings INT NOT NULL,
      over INT NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      points INT,
      actual_runs INT,
      outcome TEXT CHECK (outcome IN ('exact', 'adjacent', 'miss')),
      resolved BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT predictions_match_cycle_user_inn_over_key UNIQUE (match_id, cycle, user_id, innings, over)
    )`,
    `CREATE TABLE IF NOT EXISTS chat_messages (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages (match_id, id DESC)`,
    `ALTER TABLE predictions ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1`,
    `ALTER TABLE predictions DROP CONSTRAINT IF EXISTS predictions_match_id_user_id_innings_over_key`,
    `DO $$ BEGIN
       IF NOT EXISTS (
         SELECT 1 FROM pg_constraint WHERE conname = 'predictions_match_cycle_user_inn_over_key'
       ) THEN
         ALTER TABLE predictions
           ADD CONSTRAINT predictions_match_cycle_user_inn_over_key
           UNIQUE (match_id, cycle, user_id, innings, over);
       END IF;
     END $$`,
    `CREATE TABLE IF NOT EXISTS innings_summaries (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INT NOT NULL DEFAULT 1,
      innings INT NOT NULL,
      batting_team TEXT NOT NULL,
      total_runs INT NOT NULL,
      wickets INT NOT NULL,
      overs TEXT NOT NULL,
      highlights_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (match_id, cycle, innings)
    )`,
  ];

  for (const stmt of statements) {
    await db.query(stmt);
  }

  // Seed admin user from env safely
  const existingAdmin = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    [config.adminEmail.toLowerCase()],
  );
  if (existingAdmin.rowCount === 0) {
    const hash = await bcrypt.hash(config.adminPassword, 10);
    await db.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [randomUUID(), config.adminEmail.toLowerCase(), hash, config.adminName],
    );
  }

  // Seed default test fan account for evaluation/demo convenience
  const existingFan = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'fan@krikbuzz.live'`,
  );
  if (existingFan.rowCount === 0) {
    const fanHash = await bcrypt.hash('FanPass123!', 10);
    await db.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, 'fan@krikbuzz.live', $2, 'Demo Fan', 'fan')
       ON CONFLICT (email) DO NOTHING`,
      [randomUUID(), fanHash],
    );
  }

  // Seed demo match
  await db.query(
    `INSERT INTO matches (
      id, title, team_home, team_away, team_home_short, team_away_short,
      toss_winner, toss_decision, overs_per_innings, status, current_innings, current_cycle, next_seq
    ) VALUES (
      'demo', 'India vs Australia — T5 Live Series', 'India', 'Australia', 'IND', 'AUS',
      'India', 'bat', $1, 'live', 1, 1, 1
    ) ON CONFLICT (id) DO NOTHING`,
    [config.demoOversPerInnings],
  );
}

export function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  if (code === '23505') return true;
  const message = (err as { message?: string }).message ?? '';
  return message.includes('duplicate key value violates unique constraint');
}
