import { createServer } from 'node:http';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { getDb } from './db.js';
import { getPubSub } from './pubsub.js';
import { getChatRateLimiter } from './rateLimit.js';
import { MatchSimulator } from './simulator.js';
import { attachWebSocketServer } from './ws.js';
import { createApiRouter } from './routes.js';

export async function createAppServer() {
  const db = await getDb();
  const pubSub = getPubSub();
  const chatLimiter = getChatRateLimiter();
  const simulator = new MatchSimulator(db, pubSub, 'demo', config.simIntervalMs);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter({ db, pubSub, chatLimiter, simulator }));

  const server = createServer(app);
  attachWebSocketServer(server, db, pubSub);

  return { app, server, db, pubSub, chatLimiter, simulator };
}
