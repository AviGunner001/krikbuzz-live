# Krikbuzz Live — Real-Time Cricket Match Centre

Production-grade, mobile-first real-time cricket match centre featuring sub-second WebSocket delivery, zero-gap reconnect replay, Redis Pub/Sub horizontal scaling, AI match commentary & innings summaries, over-by-over predictions with live leaderboards, moderated fan chat, grounded "Ask the Match" Q&A (with Web Speech voice input), and offline PWA scorecard caching.

---

## Quick Start (1-Command Local Dev)

```bash
npm install && npm run dev
```

- **Web App (PWA):** `http://localhost:5173`
- **API & WebSocket:** `http://localhost:4000` (`/api/*` and `ws://localhost:4000/ws`)
- **Zero-Friction Local Defaults:**
  - If `DATABASE_URL` is unset, `apps/api` automatically boots persistent embedded PostgreSQL (`@electric-sql/pglite` in `./data/krikbuzz-pg`) with full SQL constraints.
  - If `REDIS_URL` is unset, `apps/api` gracefully falls back to an in-memory `EventEmitter` pub/sub and sliding-window rate limiter.
  - If `LLM_API_KEY` is unset, `apps/api` runs in deterministic grounded mode (`LLM_PROVIDER=fallback`).

### Docker Compose (Multi-Instance Production Topology)

Spins up **PostgreSQL 16 + Redis 7 + 2 API instances (`api-1`, `api-2`) behind an Nginx load balancer + Web frontend**:

```bash
docker compose up --build
```

- **Load Balancer:** `http://localhost:8080`
- **Frontend:** `http://localhost:5173`

---

## Seeded Admin Credentials

| Role | Email | Password |
| :--- | :--- | :--- |
| `admin` | `admin@krikbuzz.live` | `AdminPass123!` |

Sign in with these credentials in the UI to unlock the **Admin Match Control** drawer (manual ball, wicket/six/four/wide injection, pause/resume, simulator speed) or call `POST /api/matches/demo/simulate`.

---

## Architecture

```mermaid
flowchart LR
  Web["apps/web (React 19 + Tailwind + PWA SW)"] -->|REST /api| LB["Nginx Load Balancer"]
  Web -->|WS /ws?matchId=demo&since=seq| LB
  LB --> API1["apps/api #1 (Simulator + WS)"]
  LB --> API2["apps/api #2 (Stateless WS + REST)"]
  API1 -->|SQL + Atomic seq| PG[("PostgreSQL 16 / PGlite")]
  API2 -->|SQL| PG
  API1 <-->|"Pub/Sub match:{id}:events + ZSET Rate Limit"| Redis[("Redis 7 / In-Memory")]
  API2 <-->|"Pub/Sub match:{id}:events + ZSET Rate Limit"| Redis
  API1 -->|Async Commentary / Summary / Moderation / Ask| LLM["LLM Adapter (Gemini / Groq / OpenRouter / Fallback)"]
```

---

## API & WebSocket Contract

| Endpoint / Channel | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Returns `200 { "status": "ok" }` |
| `POST /api/auth/signup` | Public | Creates `fan` user, returns `201 { token, user }` (`409` on duplicate) |
| `POST /api/auth/login` | Public | Authenticates user, returns `200 { token, user }` |
| `GET /api/matches` | Public | Live match list (always includes `"demo"`) with scoreboard & `MatchFacts` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Deliveries with `seq > since` ordered `seq ASC` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Reconnect replay (`REPLAYING` -> queue drain -> `LIVE`) + real-time events |
| `POST /api/matches/:id/predictions` | Bearer | Locks `0-5`, `6-10`, `11+` prediction (`409` on duplicate or started over) |
| `GET /api/matches/:id/leaderboard` | Public | Ranked fan leaderboard (10 exact / 3 adjacent / 0 opposite) |
| `POST /api/matches/:id/chat` | Bearer | Sliding window 5 msgs / 10s (`429`), moderation (`422`), live WS broadcast |
| `POST /api/matches/:id/ask` | Optional | Grounded AI Q&A computed from `MatchFacts`; refuses missing external info |
| `POST /api/matches/:id/simulate` | Admin | Inject delivery / pause / resume / set speed (`401` / `403` enforced) |

---

## Environment Variables

See [`.env.example`](.env.example):

- `PORT` (default `4000`)
- `JWT_SECRET`
- `DATABASE_URL` (optional; defaults to embedded PGlite)
- `REDIS_URL` (optional; defaults to in-memory Pub/Sub & rate limiter)
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
- `SIM_INTERVAL_MS` (default `2500`), `DEMO_OVERS_PER_INNINGS` (default `5`)
- `LLM_PROVIDER` (`gemini` | `groq` | `openrouter` | `fallback`), `LLM_API_KEY`, `LLM_MODEL`

---

## Verification & Automated Tests

```bash
# 1. Unit tests (cricket math, prediction locking/scoring, rate limiter, grounding)
npm test

# 2. Full REST contract + 50 concurrent WS clients + 9s disconnect replay check
npm run verify:contract

# 3. Production TypeScript & Vite PWA build
npm run build
```

---

## Scaling & Architecture Answers

1. **Horizontal WebSocket & Event Fan-Out (G1):**
   Each API instance subscribes to Redis Pub/Sub channel `match:{matchId}:events` (`apps/api/src/pubsub.ts`). When the simulator (or any instance handling `POST /chat` or `POST /simulate`) persists an event, it publishes to Redis once; every API instance receives the payload and fans it out to its locally connected WebSocket sockets. Chat rate limiting uses an atomic Redis `ZSET` Lua script (`apps/api/src/rateLimit.ts`), keeping limits consistent regardless of which API replica receives a request behind Nginx.

2. **Zero-Gap, Zero-Duplicate Reconnect Replay Protocol:**
   Every ball gets a strictly monotonic integer `seq` allocated atomically inside a PostgreSQL transaction (`UPDATE matches SET next_seq = next_seq + 1 ... RETURNING next_seq - 1`). On `/ws?matchId=<id>&since=<seq>` connect (`apps/api/src/ws.ts`), the server **first** subscribes to Pub/Sub in `REPLAYING` state (buffering live events into `pendingLiveQueue`), **second** queries PostgreSQL for `seq > since ORDER BY seq ASC` and streams them sequentially tracking `lastSentSeq`, **third** drains `pendingLiveQueue` skipping any event with `seq <= lastSentSeq`, and **finally** switches the socket to `LIVE` state. This guarantees zero missed events during the DB query window and zero duplicates.

3. **Strict Grounding Architecture for AI Features:**
   The LLM is never asked to count runs, balls, overs, or wickets from raw commentary text. Instead, `computeMatchFacts()` (`apps/api/src/cricket.ts`) deterministically aggregates every persisted delivery in the current match cycle into a structured `MatchFacts` JSON object (innings totals, batting/bowling cards, extras, fall of wickets, partnerships, over totals, top performers). `POST /api/matches/:id/ask` passes only `MatchFacts` + the user's question with explicit instructions to refuse unrecorded facts (e.g., player age, weather, future outcomes), while ball commentary (`M6a`) runs asynchronously after persistence so live score delivery latency stays unaffected.

4. **What Breaks First at 100,000 Concurrent Fans (Bottlenecks & Mitigations):**
   - **Thundering-herd reconnect & replay storm:** 100k fans reconnecting together hit `SELECT ... FROM balls WHERE match_id = $1 AND seq > $2` simultaneously and strain single-node file descriptors / ephemeral ports. *Mitigation:* shard WS edge nodes behind L4/L7 load balancers (`SO_REUSEPORT`, raised `ulimit -n`), cache the recent `balls` ring buffer in Redis (`ZRANGEBYSCORE` on `seq`) so reconnect replays skip PostgreSQL, and add jittered exponential backoff on client reconnects.
   - **Full `scoreboard` payload serialization & DB re-reads:** Sending a full `ScoreboardSnapshot` JSON + calling `GET /api/matches` on every ball for 100k sockets saturates single-thread `JSON.stringify` and Postgres reads. *Mitigation:* serialize the `WsEvent` JSON buffer once per match per instance instead of per socket, publish compact ball deltas, and cache `/api/matches` in Redis/CDN with short `seq`-keyed invalidation.
   - **Chat & leaderboard hot-path contention:** Unbounded fan chat broadcasts (`100k * msg/s`) and `GROUP BY` leaderboard queries on every over end will bottleneck Postgres and client rendering. *Mitigation:* batch/throttle chat frames per 200ms window, run leaderboard aggregation via incremental materialized counters in Redis sorted sets (`ZINCRBY`), and use read replicas for analytics/Q&A.
