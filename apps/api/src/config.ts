import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  instanceId: process.env.INSTANCE_ID ?? 'api-local',
  enableSimulator: (process.env.ENABLE_SIMULATOR ?? 'true').toLowerCase() !== 'false',
  jwtSecret: process.env.JWT_SECRET ?? 'krikbuzz-dev-secret-change-in-production',
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  pgliteDataDir: process.env.PGLITE_DATA_DIR?.trim() || './data/krikbuzz-pg',
  redisUrl: process.env.REDIS_URL?.trim() || '',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'AdminPass123!',
  adminName: process.env.ADMIN_NAME ?? 'Match Referee',
  simIntervalMs: Math.max(250, Number(process.env.SIM_INTERVAL_MS ?? 2500)),
  demoOversPerInnings: Math.max(2, Number(process.env.DEMO_OVERS_PER_INNINGS ?? 5)),
  llmProvider: (process.env.LLM_PROVIDER ?? 'fallback').toLowerCase(),
  llmApiKey: process.env.LLM_API_KEY?.trim() || '',
  llmModel: process.env.LLM_MODEL?.trim() || '',
};
