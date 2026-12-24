import { WebSocketServer, WebSocket, type RawData } from 'ws';
import type { IncomingMessage, Server } from 'node:http';
import type { DbAdapter } from './db.js';
import type { PubSubAdapter } from './pubsub.js';
import type { BallEvent, WsEvent } from './types.js';

type SocketPhase = 'REPLAYING' | 'LIVE';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  phase: SocketPhase;
  lastSentSeq: number;
  pendingLiveQueue: WsEvent[];
  unsubscribe: () => void;
}

export async function fetchBallsSince(
  db: DbAdapter,
  matchId: string,
  sinceSeq: number,
): Promise<BallEvent[]> {
  const res = await db.query<{
    id: number;
    match_id: string;
    seq: number;
    cycle: number;
    innings: number;
    over: number;
    ball_in_over: number;
    legal_ball: boolean;
    runs: number;
    total_ball_runs: number;
    extra_type: BallEvent['extraType'];
    extra_runs: number;
    wicket: boolean;
    wicket_type: BallEvent['wicketType'];
    dismissed_batter: string | null;
    batter: string;
    non_striker: string;
    bowler: string;
    commentary: string;
    scoreboard_json: BallEvent['scoreboard'];
    created_at: string;
  }>(
    `SELECT id, match_id, seq, cycle, innings, over, ball_in_over, legal_ball,
            runs, total_ball_runs, extra_type, extra_runs, wicket, wicket_type,
            dismissed_batter, batter, non_striker, bowler, commentary, scoreboard_json, created_at
     FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [matchId, sinceSeq],
  );

  return res.rows.map((r) => ({
    id: r.id,
    matchId: r.match_id,
    seq: r.seq,
    cycle: r.cycle,
    innings: r.innings,
    over: r.over,
    ballInOver: r.ball_in_over,
    legalBall: r.legal_ball,
    runs: r.runs,
    totalBallRuns: r.total_ball_runs,
    extraType: r.extra_type,
    extraRuns: r.extra_runs,
    wicket: r.wicket,
    wicketType: r.wicket_type,
    dismissedBatter: r.dismissed_batter,
    batter: r.batter,
    nonStriker: r.non_striker,
    bowler: r.bowler,
    commentary: r.commentary,
    scoreboard:
      typeof r.scoreboard_json === 'string'
        ? JSON.parse(r.scoreboard_json)
        : r.scoreboard_json,
    createdAt: String(r.created_at),
  }));
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachWebSocketServer(
  server: Server,
  db: DbAdapter,
  pubSub: PubSubAdapter,
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    const host = request.headers.host || 'localhost';
    const url = new URL(request.url || '/', `http://${host}`);

    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, url);
    });
  });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, parsedUrl?: URL) => {
    const url = parsedUrl ?? new URL('http://localhost/ws?matchId=demo&since=0');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const rawSince = Number(url.searchParams.get('since') ?? '0');
    const since = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;

    const state: ClientState = {
      ws,
      matchId,
      phase: 'REPLAYING',
      lastSentSeq: since,
      pendingLiveQueue: [],
      unsubscribe: () => {},
    };

    // Subscribe BEFORE querying DB so any live events emitted during replay are buffered
    state.unsubscribe = pubSub.subscribe(matchId, (event: WsEvent) => {
      if (state.ws.readyState !== WebSocket.OPEN) return;

      if (state.phase === 'REPLAYING') {
        state.pendingLiveQueue.push(event);
        return;
      }

      if (event.type === 'ball') {
        if (event.seq <= state.lastSentSeq) return;
        state.lastSentSeq = event.seq;
      }
      sendJson(state.ws, event);
    });

    ws.on('message', (raw: RawData) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'ping') {
          sendJson(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore non-JSON pings
      }
    });

    ws.on('close', () => {
      state.unsubscribe();
      state.pendingLiveQueue.length = 0;
    });

    ws.on('error', () => {
      state.unsubscribe();
      state.pendingLiveQueue.length = 0;
    });

    // Execute Reconnect Replay Protocol (Zero Gaps, Zero Duplicates)
    void (async () => {
      try {
        const missedBalls = await fetchBallsSince(db, matchId, since);
        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (ball.seq <= state.lastSentSeq) continue;
          state.lastSentSeq = ball.seq;
          sendJson(ws, {
            type: 'ball',
            seq: ball.seq,
            emittedAt: Date.now(),
            ball,
          } satisfies WsEvent);
        }

        // Drain queued live events while skipping any seq <= lastSentSeq
        while (state.pendingLiveQueue.length > 0) {
          if (ws.readyState !== WebSocket.OPEN) return;
          const nextEvent = state.pendingLiveQueue.shift()!;
          if (nextEvent.type === 'ball') {
            if (nextEvent.seq <= state.lastSentSeq) continue;
            state.lastSentSeq = nextEvent.seq;
          }
          sendJson(ws, nextEvent);
        }

        state.phase = 'LIVE';
      } catch {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, 'Replay failed');
        }
      }
    })();
  });

  return wss;
}
