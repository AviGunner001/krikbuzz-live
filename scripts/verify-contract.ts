import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createAppServer } from '../apps/api/src/app.js';
import { config } from '../apps/api/src/config.js';
import type { BallEvent, WsEvent } from '../apps/api/src/types.js';

interface ClientTracker {
  id: number;
  ws: WebSocket | null;
  receivedSeqs: number[];
  latenciesMs: number[];
  lastSeq: number;
}

function connectWsClient(
  wsBaseUrl: string,
  since: number,
  tracker: ClientTracker,
): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=${since}`);
    tracker.ws = ws;

    const timeout = setTimeout(() => reject(new Error(`WS ${tracker.id} connect timeout`)), 5000);

    ws.on('open', () => {
      clearTimeout(timeout);
      resolve(ws);
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as WsEvent;
      if (msg.type === 'ball') {
        const seq = msg.seq;
        // Assert strictly ascending without duplicates
        if (tracker.receivedSeqs.length > 0) {
          const prev = tracker.receivedSeqs[tracker.receivedSeqs.length - 1];
          assert.ok(
            seq > prev,
            `Client ${tracker.id} received out-of-order or duplicate seq=${seq} after prev=${prev}`,
          );
        }
        tracker.receivedSeqs.push(seq);
        tracker.lastSeq = seq;

        if (typeof msg.emittedAt === 'number' && msg.emittedAt > 0) {
          const latency = Math.max(0, Date.now() - msg.emittedAt);
          tracker.latenciesMs.push(latency);
        }
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function runVerification() {
  config.pgliteDataDir = 'memory';
  config.llmProvider = 'fallback';
  const appBundle = await createAppServer();
  const { server, simulator, db, pubSub, chatLimiter } = appBundle;

  // Seed 2 balls initially
  await simulator.bowlNextBall();
  await simulator.bowlNextBall();

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

  console.log(`\n[verify-contract] Server started on ${baseUrl}`);

  try {
    // 1. GET /api/health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });
    console.log('✓ GET /api/health -> 200 { status: "ok" }');

    // 2. POST /api/auth/signup
    const fanEmail = `fan_${Date.now()}@krikbuzz.live`;
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'FanPassword123', name: 'Tester Fan' }),
    });
    assert.equal(signupRes.status, 201);
    const signupJson = (await signupRes.json()) as { token: string; user: { role: string } };
    assert.equal(signupJson.user.role, 'fan');
    const fanToken = signupJson.token;
    console.log('✓ POST /api/auth/signup -> 201 (role="fan")');

    // Duplicate signup -> 409
    const dupSignup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'FanPassword123', name: 'Tester Fan' }),
    });
    assert.equal(dupSignup.status, 409);

    // 3. POST /api/auth/login (fan + seeded admin)
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: fanEmail, password: 'FanPassword123' }),
    });
    assert.equal(loginRes.status, 200);

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminJson = (await adminLoginRes.json()) as { token: string; user: { role: string } };
    assert.equal(adminJson.user.role, 'admin');
    const adminToken = adminJson.token;
    console.log('✓ POST /api/auth/login -> 200 (fan & admin)');

    // 4. GET /api/matches
    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    assert.equal(matchesRes.status, 200);
    const matchesJson = (await matchesRes.json()) as {
      matches: Array<{
        id: string;
        score: number;
        wickets: number;
        overs: string;
        runRate: string;
        status: string;
        teams: string[];
        currentInnings: number;
      }>;
    };
    const demoMatch = matchesJson.matches.find((m) => m.id === 'demo');
    assert.ok(demoMatch, 'Must include match id "demo"');
    assert.ok(Array.isArray(demoMatch.teams) && demoMatch.teams.length === 2);
    console.log('✓ GET /api/matches -> 200 (demo match present)');

    // 5. GET /api/matches/demo/balls?since=0 and non-zero since
    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    assert.equal(ballsRes.status, 200);
    const ballsJson = (await ballsRes.json()) as { balls: BallEvent[] };
    assert.ok(ballsJson.balls.length >= 2);
    for (let i = 1; i < ballsJson.balls.length; i++) {
      assert.ok(ballsJson.balls[i].seq > ballsJson.balls[i - 1].seq);
    }
    const sinceOneRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=1`);
    assert.equal(sinceOneRes.status, 200);
    const sinceOneJson = (await sinceOneRes.json()) as { balls: BallEvent[] };
    assert.ok(sinceOneJson.balls.every((b) => b.seq > 1));
    assert.equal(sinceOneJson.balls.length, ballsJson.balls.length - 1);
    console.log('✓ GET /api/matches/demo/balls?since=<seq> -> 200 strictly ascending after seq');

    // 6. Role enforcement on POST /api/matches/demo/simulate
    const unauthSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: 'POST' });
    assert.equal(unauthSim.status, 401);

    const fanSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanSim.status, 403);

    const adminSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ event: 'six' }),
    });
    assert.equal(adminSim.status, 200);
    console.log('✓ POST /api/matches/demo/simulate -> 401 unauth / 403 fan / 200 admin');

    // 7. Predictions lock + duplicate check
    const lockedPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.ok(lockedPred.status === 400 || lockedPred.status === 409);

    const validPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(validPred.status, 201);

    const dupPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }),
    });
    assert.equal(dupPred.status, 409);
    console.log('✓ POST /api/matches/demo/predictions -> 201 valid, 409 duplicate & locked');

    // 8. GET /api/matches/demo/leaderboard
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(lbRes.status, 200);
    console.log('✓ GET /api/matches/demo/leaderboard -> 200');

    // 9. Chat moderation (422) + Sliding window rate limit (429)
    const toxicChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'fuck this umpire' }),
    });
    assert.equal(toxicChat.status, 422);
    const toxicJson = (await toxicChat.json()) as { error: string; reason: string };
    assert.equal(toxicJson.error, 'Message blocked by moderation');

    // Note: toxicChat consumed 1 slot, send 4 clean messages -> total 5 in window, 6th -> 429
    for (let i = 0; i < 4; i++) {
      const okChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fanToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: `Great shot #${i + 1}!` }),
      });
      assert.equal(okChat.status, 201);
    }

    const rateLimited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${fanToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'Message #6 should hit 429' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'), '429 must include Retry-After header');
    console.log('✓ POST /api/matches/demo/chat -> 422 moderation & 429 sliding window');

    // 10. Grounded Ask endpoint
    const groundedRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(groundedRes.status, 200);
    const groundedJson = (await groundedRes.json()) as { answer: string };
    assert.ok(groundedJson.answer.length > 5);

    const unanswerableRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the weather forecast at the stadium?' }),
    });
    assert.equal(unanswerableRes.status, 200);
    const unanswerableJson = (await unanswerableRes.json()) as { answer: string };
    assert.ok(
      /not|unavailable|cannot/i.test(unanswerableJson.answer),
      `Expected refusal for unanswerable question, got: ${unanswerableJson.answer}`,
    );
    console.log('✓ POST /api/matches/demo/ask -> grounded answer & unanswerable refusal');

    // 11. 50 Concurrent WS Clients + 9s Disconnect & Replay Verification
    console.log('\n[verify-contract] Spawning 50 concurrent WebSocket clients...');
    const trackers: ClientTracker[] = Array.from({ length: 50 }, (_, idx) => ({
      id: idx + 1,
      ws: null,
      receivedSeqs: [],
      latenciesMs: [],
      lastSeq: 0,
    }));

    await Promise.all(trackers.map((t) => connectWsClient(wsBaseUrl, 0, t)));

    // Wait briefly for initial replay to finish
    await new Promise((r) => setTimeout(r, 400));

    // Start fast simulator at 1500ms interval for load test
    simulator.setIntervalMs(1500);
    simulator.start();

    // Let 2 live balls broadcast to all 50 clients
    await new Promise((r) => setTimeout(r, 3400));

    // Disconnect 10 clients for 9 seconds while simulator continues bowling
    console.log('[verify-contract] Disconnecting 10 clients for 9 seconds...');
    const disconnected = trackers.slice(0, 10);
    for (const c of disconnected) {
      c.ws?.close();
      c.ws = null;
    }

    await new Promise((r) => setTimeout(r, 9000));

    // Reconnect those 10 clients with their last received seq
    console.log('[verify-contract] Reconnecting 10 clients with since=<lastSeq>...');
    await Promise.all(disconnected.map((t) => connectWsClient(wsBaseUrl, t.lastSeq, t)));

    // Let 2 more balls arrive for everyone
    await new Promise((r) => setTimeout(r, 3400));
    simulator.stop();

    // Fetch authoritative DB balls to compare against every single client
    const finalBallsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    const finalBallsJson = (await finalBallsRes.json()) as { balls: BallEvent[] };
    const expectedSeqs = finalBallsJson.balls.map((b) => b.seq);
    assert.ok(expectedSeqs.length >= 9, `Expected >= 9 balls bowled, got ${expectedSeqs.length}`);

    const allLatencies: number[] = [];
    for (const t of trackers) {
      // Allow any trailing replay packets within 200ms
      assert.deepEqual(
        t.receivedSeqs,
        expectedSeqs,
        `Client ${t.id} missed or duplicated balls! got=${JSON.stringify(t.receivedSeqs)} expected=${JSON.stringify(expectedSeqs)}`,
      );
      allLatencies.push(...t.latenciesMs);
      t.ws?.close();
    }

    allLatencies.sort((a, b) => a - b);
    const p50 = percentile(allLatencies, 50);
    const p95 = percentile(allLatencies, 95);
    const maxLatency = allLatencies[allLatencies.length - 1] ?? 0;

    console.log(
      `✓ 50/50 clients received all ${expectedSeqs.length} balls with ZERO gaps & ZERO duplicates`,
    );
    console.log(
      `✓ Delivery latency across ${allLatencies.length} events: p50=${p50}ms, p95=${p95}ms, max=${maxLatency}ms`,
    );
    assert.ok(maxLatency < 1000, `Max latency ${maxLatency}ms exceeded 1000ms SLA`);
    console.log('\nALL CONTRACT & 50-CLIENT LOAD CHECKS PASSED!');
  } finally {
    simulator.stop();
    await new Promise((r) => setTimeout(r, 250));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await chatLimiter.close();
    await pubSub.close();
    await db.close();
  }
}

runVerification().catch((err) => {
  console.error('\n[verify-contract] FAILED:', err);
  process.exit(1);
});
