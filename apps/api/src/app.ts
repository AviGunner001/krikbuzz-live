import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDb } from './db.js';
import { getPubSub } from './pubsub.js';
import { getChatRateLimiter } from './rateLimit.js';
import { MatchSimulator } from './simulator.js';
import { attachWebSocketServer } from './ws.js';
import { createApiRouter } from './routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function createAppServer() {
  const db = await getDb();
  const pubSub = getPubSub();
  const chatLimiter = getChatRateLimiter();
  const simulator = new MatchSimulator(db, pubSub, 'demo', config.simIntervalMs);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter({ db, pubSub, chatLimiter, simulator }));

  // Serve built web PWA when present (supports single-port `npm start`)
  const webDistDir = resolve(__dirname, '../../../apps/web/dist');
  if (existsSync(resolve(webDistDir, 'index.html'))) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(resolve(webDistDir, 'index.html'));
    });
  }

  const server = createServer(app);
  attachWebSocketServer(server, db, pubSub);

  return { app, server, db, pubSub, chatLimiter, simulator };
}
