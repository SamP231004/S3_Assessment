# S3 Assessment: Agent Behavior Monitor

This project implements a lightweight monitoring system for unreliable AI development agents. It ingests noisy event streams, normalizes and deduplicates them, computes per-session metrics, detects loop/drift/failure behaviors with practical heuristics, and surfaces the results in a minimal dashboard.

## Stack

- Node.js HTTP server for the API and UI
- Browser-based dashboard with no build step
- In-memory event store for fast local setup
- Node CLI simulator for noisy multi-session traffic
- Shared `.env` configuration for runtime defaults

## Setup

1. Review or edit `.env` for your local defaults:

```bash
copy .env.example .env
```

2. Start the app:

```bash
npm start
# or run the root wrapper directly:
node server.js
```

3. In another terminal, simulate activity:

```bash
node agent.js --scenario normal
node agent.js --scenario loop --multi-session
node agent.js --scenario drift --multi-session
node agent.js --scenario failure

# or use the package script equivalent:
npm run simulate -- --scenario loop
```

4. Open the URL configured in `.env`:

```text
http://localhost:3000
```

## Project Structure

- `backend/`: API runtime, detection logic, env loader, and simulator
- `frontend/public/`: dashboard HTML, CSS, and browser-side JavaScript
- `.env`: runtime defaults for the backend and simulator
- `server.js` and `agent.js`: root wrappers that forward to the backend folder

## API

### `POST /events`

Accepts a raw event payload shaped like the assessment input. The server tolerates:

- out-of-order timestamps
- duplicate events
- missing metadata
- duplicate step numbers
- partial payloads
- mixed concurrent sessions
- bursty writes

Duplicate detection is handled via a content fingerprint based on the normalized payload, so the same event can be sent repeatedly without inflating metrics.

## Environment Variables

Important runtime values are read from `.env`:

- `HOST`: host name used in server startup logs
- `PORT`: backend HTTP port
- `FRONTEND_DIR`: folder served for dashboard assets
- `API_BASE_URL`: default API target for the simulator and frontend config
- `DASHBOARD_REFRESH_MS`: dashboard polling interval
- `AGENT_DELAY_MS`: default delay between simulated events
- `MAX_BODY_BYTES`: ingestion request size guard

CLI flags still override `.env` values when explicitly passed, but `.env` is now the default source for important runtime configuration.

### `GET /api/sessions`

Returns per-session summaries for the dashboard.

### `GET /api/sessions/[sessionId]`

Returns one session summary plus its ordered event timeline.

## Architecture Overview

The app is intentionally simple for local execution:

- `backend/server.js`: ingestion API, in-memory storage, ordering, metrics, detection, env-aware config, and static file serving
- `backend/agent.js`: noisy CLI simulator with `.env` defaults
- `backend/config.js`: shared `.env` loader and configuration resolution
- `frontend/public/index.html`: dashboard shell
- `frontend/public/app.js`: polling UI for sessions, issues, and timelines
- `frontend/public/app.css`: minimal styling

Events are stored by `session_id`, but every session is recomputed from its ordered event stream when the UI requests data. Since this is a take-home scope, I chose correctness and transparency over premature optimization.

## Detection Logic

### Loop Detection

Loop detection avoids exact-string matching. Instead, it compares neighboring actions using:

- action type similarity
- token-overlap similarity across action/file/input/output text
- closeness of step numbers
- short oscillation patterns like `A -> B -> A`

This catches repeated behavior with slight prompt or command variations, which is more realistic than checking for identical strings.

### Drift Detection

The session is split into early and late halves. The detector compares:

- text/topic overlap between the two halves
- shared file overlap
- action distribution shifts

If the later half diverges significantly from the earlier working set, the session is flagged as drifting. This is useful when the agent quietly changes target areas rather than failing loudly.

### Failure Detection

Failure detection considers both:

- maximum consecutive failure run
- overall failure ratio

This reduces false positives from one-off failures while still catching retry spirals and sessions that never stabilize.

## Storage Choice

I chose in-memory storage instead of a database because:

- setup stays nearly frictionless for a local review
- the session model is small enough for a short-lived demo
- recomputation is easy to reason about

Trade-off:

- data is lost on restart
- there is no horizontal scaling story yet
- burst durability is limited to process memory

For a production version, I would move ingestion into a durable queue and persist normalized events plus derived session aggregates in a database.

## Real-Time vs Batch

This implementation is pseudo-real-time:

- ingestion updates the shared store immediately
- the UI polls every 1.5 seconds
- summaries are recomputed on read

Trade-off:

- polling is simpler than websockets or SSE for a time-boxed build
- recompute-on-read is easy to validate but less efficient at scale

For a larger system, I would shift to stream processing with incremental aggregates and push-based updates.

## Time-Constrained Trade-Offs

- Used a process-local store instead of durable infrastructure
- Chose polling instead of a true streaming UI
- Focused on interpretable heuristics rather than ML-based anomaly detection
- Kept authentication and persistence out of scope
- Replaced the initial framework-first UI approach with a zero-build server/UI so the assessment stays runnable in this environment without toolchain friction
- Did not add a formal test suite due to the time-box; the simulator is the main validation tool

## Notes

- Partial payloads are accepted and normalized instead of rejected outright.
- Unknown or missing statuses become `unknown` instead of poisoning the event.
- Events are ordered by `timestamp`, then ingestion order, so late arrivals still appear in the correct place for analysis.
