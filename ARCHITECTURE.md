# Krikbuzz Live — System Architecture

This document describes the system architecture, data model, real-time protocols, AI grounding pipeline, and key engineering trade-offs for **Krikbuzz Live**.

---

## 1. System Architecture Diagram

```mermaid
flowchart LR
  Web["apps/web (React 19 + Tailwind + Vite PWA)"] -->|REST /api/*| LB["Nginx Load Balancer (ip_hash)"]
  Web -->|WS /ws?matchId=demo&since=seq| LB
  LB --> API1["apps/api #1 (Simulator + WS Hub + REST)"]
  LB --> API2["apps/api #2 (Stateless WS Hub + REST)"]
  API1 -->|SQL + Atomic seq| PG[("PostgreSQL 16 / Embedded PGlite")]
  API2 -->|SQL| PG
  API1 <-->|"Pub/Sub match:{id}:events + ZSET Rate Limit"| Redis[("Redis 7 / In-Memory")]
  API2 <-->|"Pub/Sub match:{id}:events + ZSET Rate Limit"| Redis
  API1 -->|Async Commentary / Summary / Moderation / Ask| LLM["LLM Adapter (Gemini / Groq / OpenRouter / Fallback)"]
```

### Zero-Gap, Zero-Duplicate Reconnect Replay Protocol

```mermaid
sequenceDiagram
  participant Client as WebSocket Client
  participant WS as WS Handler (ws.ts)
  participant Bus as Pub/Sub (Redis / Memory)
  participant DB as PostgreSQL / PGlite

  Client->>WS: Connect /ws?matchId=demo&since=12
  Note over WS: Phase = REPLAYING (lastSentSeq = 12)
  WS->>Bus: Subscribe match:demo:events (buffer in pendingLiveQueue)
  WS->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 12 ORDER BY seq ASC
  Bus-->>WS: Live ball seq=15 arrives mid-query (buffered)
  DB-->>WS: Rows seq=13, 14, 15
  WS->>Client: Send ball seq=13, 14, 15 (lastSentSeq = 15)
  Note over WS: Drain pendingLiveQueue, skipping seq <= 15
  WS->>WS: Switch Phase = LIVE
```

---

## 2. Data Model

All state is stored in PostgreSQL (via `pg` when `DATABASE_URL` is set, or persistent embedded `@electric-sql/pglite` at `./data/krikbuzz-pg` in local dev):

```mermaid
erDiagram
  users ||--o{ predictions : submits
  users ||--o{ chat_messages : sends
  matches ||--o{ balls : records
  matches ||--o{ predictions : tracks
  matches ||--o{ chat_messages : hosts
  matches ||--o{ innings_summaries : summarizes

  users {
    text id PK
    text email UK
    text password_hash
    text name
    text role "CHECK (role IN ('fan','admin'))"
    timestamptz created_at
  }

  matches {
    text id PK
    text title
    text team_home
    text team_away
    int overs_per_innings
    text status
    int current_innings
    int current_cycle
    int next_seq "Atomic monotonic ball sequence"
  }

  balls {
    serial id PK
    text match_id FK
    int seq "UNIQUE (match_id, seq)"
    int cycle
    int innings
    int over
    int ball_in_over
    boolean legal_ball
    int runs
    int total_ball_runs
    text extra_type
    int extra_runs
    boolean wicket
    text wicket_type
    text batter
    text non_striker
    text bowler
    text commentary
    jsonb scoreboard_json
  }

  predictions {
    serial id PK
    text match_id FK
    int cycle
    text user_id FK
    int innings
    int over
    text bucket "CHECK ('0-5','6-10','11+')"
    int points "10 exact, 3 adjacent, 0 miss"
    int actual_runs
    text outcome
    boolean resolved
  }

  chat_messages {
    serial id PK
    text match_id FK
    text user_id FK
    text user_name
    text text
    timestamptz created_at
  }

  innings_summaries {
    serial id PK
    text match_id FK
    int cycle
    int innings
    text batting_team
    int total_runs
    int wickets
    text overs
    jsonb highlights_json
  }
```

### Key Constraints & Indexes
- `balls`: `UNIQUE (match_id, seq)` and indexes `idx_balls_match_seq (match_id, seq)`, `idx_balls_match_cycle (match_id, cycle, seq)` for fast replay queries.
- `predictions`: `UNIQUE (match_id, cycle, user_id, innings, over)` enforces one prediction per fan per over at the database layer (`409 Conflict` on duplicate).
- `innings_summaries`: `UNIQUE (match_id, cycle, innings)` stores the 3-highlight AI summary per completed innings.
- `chat_messages`: `idx_chat_match_id (match_id, id DESC)` retrieves the latest 60 messages quickly.

---

## 3. AI Grounding & Guardrails

1. **Deterministic Fact Aggregation (`computeMatchFacts`):**
   - `apps/api/src/cricket.ts` reduces every persisted delivery in the active cycle into a strongly typed `MatchFacts` object (totals, legal-ball overs, CRR/RRR, extras breakdown, batting/bowling cards, partnerships, fall of wickets, top scorer, top wicket-taker).
   - The LLM **never** counts runs, balls, or wickets from prose.
2. **Non-Blocking Ball Commentary:**
   - `MatchSimulator` inserts the ball with an immediate deterministic broadcast line and publishes the `ball` WS event right away (`< 100ms` fan-out).
   - `generateBallCommentary` runs asynchronously afterward, updates `balls.commentary`, and emits a `commentary` WS patch event.
3. **Grounded Q&A & Refusal Policy:**
   - `answerMatchQuestion` screens out-of-scope topics (`detectOutOfScopeQuestion`: player age/bio, weather, stadium/venue, coaches, umpires, future win predictions) before invoking the LLM, then constrains the prompt to `MatchFacts` JSON only.
4. **Rate-Limit & 429 Circuit-Breaker:**
   - `llm.ts` enforces an `8000ms` timeout and a `429` cooldown window (`llmCooldownUntilMs`) so Free-Tier quota exhaustion (`15` RPM) cleanly switches to deterministic fallback without spamming errors or blocking requests.

---

## 4. Key Trade-Offs & Scaling to 100,000 Fans

| Decision | Chosen Approach | Trade-Off & Rationale |
| :--- | :--- | :--- |
| **Local vs Production DB** | Dual driver (`pg` + persistent `@electric-sql/pglite`) | Single codebase runs zero-config locally with real SQL constraints while targeting PostgreSQL 16 in Docker/prod. |
| **Pub/Sub & Rate Limiting** | Redis (`ioredis` + Lua `ZSET`) with `EventEmitter` fallback | Enables horizontal multi-instance WS scaling (`api-1`, `api-2`) and consistent `5 msgs / 10s` chat limits across nodes without requiring Redis for local tests. |
| **Sequence Replay** | Subscribe-before-DB-query + `pendingLiveQueue` drain | Guarantees zero missed balls and zero duplicates during reconnect without locking the ball writer. |
| **Single-Service Production Option** | `apps/api` serves `apps/web/dist` when built | Allows deploying API + Web + WS + Simulator together on stateful container hosts (Render/Railway/Fly.io/Docker) with no CORS or split-origin WS issues. |
| **Serverless Edge Deployment** | Cloudflare Workers + SQLite Durable Object (`apps/worker`) + Vercel PWA (`apps/web`) | Runs the `demo` simulator via demand-driven Durable Object `alarm()` (`2800ms` while fans are active, sleeping after `90s` idle), Hibernating WebSockets (`ctx.acceptWebSocket`), and embedded SQLite (`ctx.storage.sql`) cleanly within free-tier quotas. |

### What Breaks First at 100,000 Concurrent Fans?
1. **Reconnect replay DB thundering herd:** 100k fans reconnecting after a network blip hit `SELECT ... FROM balls WHERE seq > $2` simultaneously.
   - *Mitigation:* Cache the active cycle's ball ring buffer in Redis (`ZRANGEBYSCORE` by `seq`) so replays avoid PostgreSQL, and apply jittered exponential backoff on client reconnects.
2. **Per-socket JSON serialization & `/api/matches` polling:** Calling `JSON.stringify` 100k times per ball and having clients call `refreshMatchState()` on each ball will saturate CPU and DB reads.
   - *Mitigation:* Serialize each `WsEvent` frame once per match per WS edge node, include delta/facts directly or cache `/api/matches` in Redis/CDN keyed by `seq`, and fan out across sharded WS edge instances.
3. **Chat & leaderboard hot-path contention:** Unthrottled chat fan-out and `GROUP BY` leaderboard queries on over completion will bottleneck DB and browser DOM updates.
   - *Mitigation:* Batch/coalesce chat frames every `200ms` and maintain live leaderboards incrementally in Redis Sorted Sets (`ZINCRBY`).
