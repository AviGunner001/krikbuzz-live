import { config } from './config.js';
import { createAppServer } from './app.js';

async function main() {
  const { server, db, pubSub, chatLimiter, simulator } = await createAppServer();

  // Seed initial 3 balls on fresh startup so UI immediately shows live scoreboard on first visit
  const existing = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM balls WHERE match_id = 'demo'`,
  );
  if (config.enableSimulator && Number(existing.rows[0]?.cnt ?? 0) === 0) {
    for (let i = 0; i < 3; i++) {
      await simulator.bowlNextBall();
    }
  }

  if (config.enableSimulator) {
    simulator.start();
  }

  server.listen(config.port, () => {
    console.log(
      `[krikbuzz-api:${config.instanceId}] listening on http://localhost:${config.port} (db=${db.driver}, pubsub=${pubSub.mode}, sim=${config.enableSimulator})`,
    );
  });

  const shutdown = async () => {
    simulator.stop();
    server.close();
    await chatLimiter.close();
    await pubSub.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
