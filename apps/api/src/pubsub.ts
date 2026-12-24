import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { config } from './config.js';
import type { WsEvent } from './types.js';

export type MatchEventHandler = (event: WsEvent) => void;

export interface PubSubAdapter {
  publish(matchId: string, event: WsEvent): Promise<void>;
  subscribe(matchId: string, handler: MatchEventHandler): () => void;
  close(): Promise<void>;
  readonly mode: 'redis' | 'memory';
}

class MemoryPubSub implements PubSubAdapter {
  readonly mode = 'memory' as const;
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    this.emitter.emit(`match:${matchId}:events`, event);
  }

  subscribe(matchId: string, handler: MatchEventHandler): () => void {
    const channel = `match:${matchId}:events`;
    this.emitter.on(channel, handler);
    return () => {
      this.emitter.off(channel, handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

class RedisPubSub implements PubSubAdapter {
  readonly mode = 'redis' as const;
  private pub: Redis;
  private sub: Redis;
  private handlers = new Map<string, Set<MatchEventHandler>>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3 });

    this.sub.on('message', (channel: string, raw: string) => {
      const set = this.handlers.get(channel);
      if (!set || set.size === 0) return;
      try {
        const parsed = JSON.parse(raw) as WsEvent;
        for (const fn of set) {
          fn(parsed);
        }
      } catch {
        // Ignore malformed messages
      }
    });
  }

  async publish(matchId: string, event: WsEvent): Promise<void> {
    const channel = `match:${matchId}:events`;
    await this.pub.publish(channel, JSON.stringify(event));
  }

  subscribe(matchId: string, handler: MatchEventHandler): () => void {
    const channel = `match:${matchId}:events`;
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
      void this.sub.subscribe(channel);
    }
    set.add(handler);
    return () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        void this.sub.unsubscribe(channel);
      }
    };
  }

  async close(): Promise<void> {
    await this.pub.quit();
    await this.sub.quit();
  }
}

let pubSubInstance: PubSubAdapter | null = null;

export function getPubSub(): PubSubAdapter {
  if (pubSubInstance) return pubSubInstance;
  if (config.redisUrl) {
    pubSubInstance = new RedisPubSub(config.redisUrl);
  } else {
    pubSubInstance = new MemoryPubSub();
  }
  return pubSubInstance;
}
