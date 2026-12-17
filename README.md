<div align="center">

# Devyro Backend

Backend for the **Job Portal** platform (Devyro), built with **TypeScript + Express + PostgreSQL**. It covers the full hiring flow (companies, job postings, applications, saved jobs, notifications, blog), realtime group messaging and AI integration. It ships with an auto-generated API contract (OpenAPI), full observability (metrics, tracing, alerting) and a CI pipeline covering testing, security and performance.

</div>

![Node](https://img.shields.io/badge/node-22.x-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-6BA539?logo=openapiinitiative&logoColor=white)

## Table of contents

- [Tech stack](#tech-stack)
- [Architecture overview](#architecture-overview)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Common commands](#common-commands)
- [Database & migrations](#database--migrations)
- [API contract (OpenAPI)](#api-contract-openapi)
- [Testing](#testing)
- [Performance & load testing (k6)](#performance--load-testing-k6)
- [Observability](#observability)
- [CI (GitHub Actions)](#ci-github-actions)
- [Production deployment](#production-deployment)
- [Security](#security)
- [Related documentation](#related-documentation)

---

## Tech stack

| Area | Technology |
|---|---|
| Runtime / Framework | Node.js 22 (LTS), TypeScript, Express 4 |
| Database / ORM | PostgreSQL 16, TypeORM (migrations, `synchronize: false`) |
| Cache / Session | Redis (ioredis): cache, rate limiting, token blacklist, sessions, idempotency |
| Authentication | JWT (HS256) with **refresh token rotation**, bcrypt (native, bcryptjs fallback) |
| Message broker | RabbitMQ (`amqplib`), publisher confirms, retry queue + DLQ, **Outbox pattern** |
| Realtime | Socket.IO + Redis adapter (multi-instance safe) |
| API contract | OpenAPI 3.0, Swagger UI, Zod (validation + spec generation) |
| Observability | Prometheus, Grafana, OpenTelemetry, Tempo, Alertmanager |
| Error tracking | Sentry |
| Logging | Winston (JSON to stdout), Morgan |
| Media | Cloudinary |
| AI | `@google/generative-ai` (Gemini) |
| Load testing | k6 (InfluxDB &rArr; Grafana) |
| CI | GitHub Actions: typecheck, build, OpenAPI check, integration tests, promtool, audit, gitleaks, Trivy |

## Architecture overview

```
Client ──► Nginx (TLS, WS, layer-2 rate limit)
              │
              ▼
        API (Express + Socket.IO) ──► PostgreSQL (TypeORM)
          │   │   │
          │   │   └──► Redis (cache / rate limit / session / pub-sub adapter)
          │   └──────► Outbox ─► RabbitMQ ─► Consumer (retry queue &rArr; DLQ)
          │
          ├──► Cloudinary (upload)   ├──► SMTP (Nodemailer)   └──► Gemini (AI)
          │
          ├─ /metrics ───────► Prometheus ─► Alertmanager ─► Telegram
          │                         └──────► Grafana (4 dashboards)
          ├─ OTLP traces ───► OTel Collector ─► Tempo
          └─ 5xx errors ────► Sentry  (tagged with requestId + traceId)
```

Notable design decisions:

- **Outbox pattern:** events (e.g. group chat) are written to the `outbox_events` table in the same transaction, then relayed to RabbitMQ, so nothing is lost when the broker is down.
- **Queue-based retries:** failed messages go to `<queue>.retry` (TTL &rArr; dead-lettered back to the original queue), up to 5 attempts, then into `dead-letter.queue`.
- **Cache-aside** for the total count of jobs matching a filter (single-flight, TTL jitter, timeout, circuit breaker): if Redis fails, correct data is still served from the DB.
- **Idempotency:** POST endpoints that create resources support the `Idempotency-Key` header.
- **Correlation:** every log line carries `requestId` (`X-Request-Id`), `traceId` and `spanId`.

## Getting started

### Requirements

- Node.js **22.x**
- Docker + Docker Compose
- `make` (optional, for the shortcuts)

### 1. Install

```bash
git clone <repo-url> devyro-backend
cd devyro-backend
npm ci
cp .env.example .env     # then fill in the values (see Environment variables)
```

### 2. Run with Docker (recommended)

```bash
make dev
```

This builds the `api` image and brings up the full dev stack (API + PostgreSQL + Redis + RabbitMQ) using the `full` profile.

### 3. Or run the API on the host

Start only the infrastructure and run the API with Node on your machine (hot reload via `ts-node-dev`):

```bash
docker compose -f docker-compose.dev.yml up -d db redis rabbitmq
npm run migration:run
npm run dev
```

### Service ports (dev)

| Service | URL / Port |
|---|---|
| API | `http://localhost:5000` |
| Swagger UI | `http://localhost:5000/docs` |
| PostgreSQL | `localhost:5434` (user `postgres`, DB `job_portal_v1`) |
| Redis | `localhost:6379` |
| RabbitMQ AMQP / Management | `5672` / `http://localhost:15672` (`guest/guest`) |
| Grafana (`monitoring` profile) | `http://localhost:3000` (`admin/admin`) |
| Prometheus | `http://localhost:9090` |
| Alertmanager | `http://localhost:9093` |

> The credentials above are for the **dev environment only**. Production uses `docker-compose.prod.yml` with mandatory secrets.

### Health checks

```bash
curl http://localhost:5000/health         # liveness
curl http://localhost:5000/health/ready   # readiness: DB + Redis + MQ (503 while shutting down)
```

## Environment variables

The full list lives in `.env.example` (dev) and `.env.prod.example` (production). Main groups:

| Group | Variables |
|---|---|
| Database | `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, `DB_POOL_MAX`, `DB_SSL` (`false` \| `verify` \| `no-verify`), `DB_SSL_CA`, `DB_STATEMENT_TIMEOUT_MS` |
| Redis | `REDIS_URL`, `REDIS_TLS_REJECT_UNAUTHORIZED` |
| RabbitMQ | `RABBITMQ_URL`, `MQ_RETRY_DELAY_MS` (default 5s) |
| Outbox | `OUTBOX_POLL_MS`, `OUTBOX_BATCH_SIZE` |
| Auth | `JWT_SECRET`, `JWT_REFRESH_SECRET` (each ≥ 32 characters, and different from each other) |
| Network / CORS | `CORS_ORIGIN` (multiple values, comma-separated), `TRUST_PROXY` (hop count or CIDR) |
| Cache | `CACHE_ENABLED`, `CACHE_JOB_COUNT_TTL_S`, `CACHE_OP_TIMEOUT_MS` |
| External services | `GEMINI_API_KEY`, Cloudinary credentials, SMTP settings, `CLOUDINARY_TIMEOUT_MS`, `EMAIL_TIMEOUT_MS` |
| Docs | `DOCS_ENABLED`, `DOCS_BASIC_AUTH` (`user:pass`) |
| Observability | `METRICS_TOKEN`, `METRICS_PUBLIC`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_TRACES_SAMPLER_ARG`, Sentry DSN |
| Logging / Realtime | `LOG_TO_FILE`, `WS_PRESENCE_BROADCAST` |
| Config validation | `ENV_STRICT=true` &rArr; refuse to start on weak configuration in production |

In production the app warns when JWT secrets are short or identical, or `CORS_ORIGIN` is missing; `/metrics` stays closed unless `METRICS_TOKEN` is set.

## Common commands

### Makefile

| Command | Description |
|---|---|
| `make dev` | Build `api` and start the dev stack (always safe after changing dependencies or the Dockerfile) |
| `make restart-api` | Quickly restart the API process without rebuilding (when only scripts/env changed) |
| `make monitoring` | Start the dev stack plus monitoring (Prometheus, Grafana, Tempo, …) with OpenTelemetry enabled |
| `make down` / `make down-monitoring` | Stop the corresponding stack |
| `make restart` | `down`, then `dev` |
| `make ps` | List containers |
| `make logs` / `make logs-api` | RabbitMQ logs / API logs |
| `make openapi` | Regenerate `docs/openapi/openapi.json` |
| `make alerts-test` | Validate and unit-test Prometheus rules with `promtool` (in a container) |
| `make smoke` / `load` / `spike` / `stress` | Run the corresponding k6 test |
| `make clean` | Stop the stack and **delete volumes** |

### npm scripts

| Script | Description |
|---|---|
| `npm run dev` | Dev server with hot reload (`ts-node-dev`) |
| `npm run build` / `npm start` | Compile TypeScript &rArr; `dist/` / run in production mode |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run migration:generate \| create \| run \| revert \| show` | Manage TypeORM migrations |
| `npm run migration:run:prod` | Run migrations from the build output (`dist/`) |
| `npm run start:render` | Migrate then start (for Render) |
| `npm run seed:load` | Seed a large synthetic dataset for load testing |
| `npm run verify` | Run the full integration test suites |
| `npm run verify:types` | Separate typecheck for `scripts/verify` |
| `npm run openapi:generate` / `openapi:check` | Generate / validate the OpenAPI spec |

## Database & migrations

- TypeORM with `synchronize: false`; every schema change goes through a migration in `src/migrations/`.
- `migrationsTransactionMode: "each"` lets `CREATE INDEX CONCURRENTLY` migrations run without locking writes.
- Indexes are also declared in the entities so the schema never drifts (CI will catch it).

Rules when writing a migration:

1. Always include a tested `down()`.
2. Follow **expand/contract**: the previous API version must still work against the new schema (add first, drop in a later release).
3. Indexes on large tables use `CONCURRENTLY` (`transaction = false`).

```bash
npm run migration:generate -- src/migrations/MigrationName
npm run migration:run
npm run migration:revert      # revert the last migration
npm run migration:show
```

In production the image has no npm, so migration rollback runs the TypeORM CLI through `node` (see the [runbook](docs/runbook.md#3-rollback)).

## API contract (OpenAPI)

- **Swagger UI:** `GET /docs` (in production set `DOCS_ENABLED=true`, preferably with `DOCS_BASIC_AUTH`)
- **Runtime spec:** `GET /docs/openapi.json`
- **Spec committed to the repo:** `docs/openapi/openapi.json` (the frontend uses this file in CI)

### Using it on the frontend (generate TypeScript types)

```bash
npx openapi-typescript https://<api>/docs/openapi.json -o src/api/schema.d.ts
# or from the file in the backend repo:
npx openapi-typescript ../backend/docs/openapi/openapi.json -o src/api/schema.d.ts
```

```ts
import createClient from "openapi-fetch";
import type { paths } from "./schema";

const api = createClient<paths>({ baseUrl: "/api/v1" });
const { data } = await api.GET("/jobs", { params: { query: { page: 1, limit: 12 } } });
```

**Envelope:** `{ success, message?, data?, pagination?, meta? }`
**Errors:** `{ success: false, message, errors: [{ field, message }], code?, requestId? }`

### How the docs are generated (they can't drift from the code)

| Part | Source | Can it drift? |
|---|---|---|
| method, path | read from Express `router.stack` (`src/openapi/introspect.ts`) | No |
| params / query / body | the same Zod validator used in `validate(schema)` | No |
| auth (`protect` / `optionalAuth` / `adminOnly`), rate limit, idempotency, multipart | detected from the middleware stack | No |
| **response** `data` | hand-written in `src/openapi/catalog/*.ts` (+ DTOs in `src/openapi/schemas/`) | **Yes**, but router ↔ catalog is locked by `openapi:check` |

### Adding / changing an endpoint

1. Do the usual: validator &rArr; repository &rArr; service &rArr; controller &rArr; route (remember `validate(schema)`).
2. Add one entry to the module's catalog: `"POST /jobs/:id/xxx": { summary, status?, data?, paginated?, roles?, … }`. The key is `METHOD /path`, relative to the `/api/v1` prefix, Express-style.
3. If the response uses a new DTO: add a Zod schema in `src/openapi/schemas/*` with `.meta({ id: "DtoName" })`.
4. Run `npm run openapi:generate` and **commit** `docs/openapi/openapi.json`.
5. New router module: add one line to `src/routes/index.ts` (`apiRouters`); both `app.ts` and OpenAPI read that list.

`npm run openapi:check` (run in CI) fails when: a route has no description, a description exists for a non-existent route, the spec is not valid OpenAPI 3.0, or the committed file is stale.

### Contract notes for the frontend

- `decimal` columns (`salaryMin/Max`, `hourlyRateMin/Max`, `rating`) are returned as **strings** (`"1500.00"`): use `Number()` before doing arithmetic.
- `GET /groups/:id/messages` returns both `data.{total,hasMore}` (legacy) and `pagination` (standard): migrate to `pagination`.
- `GET /analytics/overview` returns `counts` twice (`data.counts` and top-level `counts`): use `data.counts`.
- Resource-creating POSTs support `Idempotency-Key` (a UUID generated once per submit).
- `GET /jobs?summary=true` omits `description`/`requirement` from the list (≈79% smaller body).
- Socket: `group:join:room` may return `{ ok: false }` via ack if the user is not an ACTIVE member.
- A few aggregate endpoints (`users/search`, `applications/*`, `groups` create/update, media upload) are documented **partially**, because the service returns relation-dependent shapes.

## Testing

The integration suite runs against real Postgres + Redis (RabbitMQ is mocked in the `mq-reconnect` suite):

```bash
export NODE_ENV=test DB_DATABASE=job_portal_test   # DB name must end with _test
npm run migration:run
npm run verify
```

- **16 suites / 234 checks**, covering clean migrations, no schema drift, business behaviour, `hardening` (security), `pagination`, `cache-perf`, `analytics`, `mq-reconnect`, and more.
- `verify` refuses to run on a database whose name doesn't end in `_test` / `_loadtest`, to avoid wiping real data.
- Suites live in `scripts/verify/suites/`.

## Performance & load testing (k6)

### Smoke / load / spike / stress via Makefile

```bash
make smoke    # quick scenario check
make load     # steady load
make spike    # sudden surge
make stress   # find the breaking point
```

k6 results are pushed to InfluxDB and can be viewed in Grafana (`monitoring` stack).

### Baseline with realistic data

```bash
export DB_HOST=… DB_PORT=5432 DB_USERNAME=… DB_PASSWORD=… DB_DATABASE=job_portal_test
npm run migration:run
npm run seed:load -- --reset            # ~16 s: 60k jobs, ~250k applications, 20k users

npm run build && NODE_ENV=production TRUST_PROXY=1 node --max-old-space-size=384 dist/server.js

k6 run -e PROFILE=smoke    -e PEAK=10  k6/scripts/baseline.test.js
k6 run -e PROFILE=baseline -e PEAK=60  k6/scripts/baseline.test.js
k6 run -e PROFILE=stress   -e PEAK=200 k6/scripts/baseline.test.js
```

The scenario simulates real users (1–8 s think time, one IP per VU, reused tokens) across 21+ endpoints, each with its own p95 threshold.

### Optimization results (1 vCPU sandbox, k6 + Node + DB sharing one core)

| Metric | Before | After |
|---|---:|---:|
| Baseline 60 VU: p95 | 416 ms | **58 ms** |
| Baseline 60 VU: endpoints meeting target | 12/21 | **22/22** |
| Stress 250 VU: p95 | 563 ms | **121 ms** |
| DB time per default job-list view | ~230 ms | **~5.5 ms** |

> Absolute numbers are inflated by the test environment; the **improvement ratios** are what's trustworthy. The breaking point lies between 250 and 800 VU. Methodology, measurement limits and remaining work: [`docs/performance.md`](docs/performance.md).

## Observability

```bash
make monitoring     # api + db + redis + rabbitmq + the whole monitoring stack (OTEL enabled automatically)
```

| Component | Role |
|---|---|
| **Prometheus** | Scrapes `/metrics`, alert rules + recording rules (`prometheus/rules/`) |
| **Grafana** | 4 dashboards: *API Overview*, *Data stores*, *Async*, *Node runtime* (JSON in `grafana/dashboards/`) |
| **Alertmanager** | `critical` &rArr; Telegram immediately, `warning` &rArr; Telegram (grouped), `info` shown in Grafana only |
| **OpenTelemetry + Tempo** | Traces for HTTP, Express, SQL, Redis, RabbitMQ publish/consume, Socket.IO |
| **Sentry** | 5xx / unexpected errors, tagged with `requestId` & `traceId` |
| **Winston + Morgan** | JSON logs to stdout with `requestId`/`traceId`/`spanId`; structured audit log (`audit: true`) |

- **SLOs:** 99.5% of requests non-5xx; 95% of requests < 500 ms, with fast/slow burn-rate alerts.
- **Validate rules without running the stack:** `make alerts-test`.
- **Cardinality rule:** metric labels must be finite values (route pattern, operation, queue, service); never userId, raw URLs, emails or SQL text.

Dashboard details, metric catalog, tracing and the **per-alert runbook**: [`docs/observability.md`](docs/observability.md).

## CI (GitHub Actions)

The `.github/workflows/ci.yml` workflow runs on every pull request and every push to `master`:

| Job | What it does |
|---|---|
| `verify` | `tsc --noEmit`, build, `openapi:check` (compares JSON content, not text) |
| `integration` | `npm run verify` on Postgres 16 + Redis 7: clean migrations, no schema drift, behavioural tests |
| `alerts` | `promtool check/test rules`, `amtool check-config`, OTel Collector config validation |
| `security` | `npm audit --omit=dev --audit-level=high` (blocks high/critical) + **gitleaks** secret scan over the full history |
| `image` | Build the production image, **Trivy** scan for HIGH/CRITICAL (pinned by commit SHA), validate `docker-compose.prod.yml` |

Dependabot is configured to track dependency and GitHub Actions updates.

## Production deployment

Production uses `docker-compose.prod.yml`: no datastore ports published, mandatory secrets, log rotation, resource limits, a dedicated `migrate` service, and monitoring behind a profile.

```bash
export ENV="--env-file .env.prod -f docker-compose.prod.yml"
API_TAG=$(git rev-parse --short HEAD) docker compose $ENV build api
API_TAG=<tag> docker compose $ENV run --rm migrate      # run once, before swapping the API
API_TAG=<tag> docker compose $ENV up -d api
curl -fsS http://127.0.0.1:5000/health/ready            # must return 200
```

Pre-release checklist, rollback procedure, backup/restore and infrastructure incident handling: [`docs/runbook.md`](docs/runbook.md).

Notes:

- Production image: multi-stage, non-root, `tini`, healthcheck, and **no npm/npx/corepack/yarn**.
- Deploying on Render: `npm run start:render` already includes migrations; with multiple instances, use a separate pre-deploy command for migrations.
- A sample Nginx config (TLS, WebSocket, gzip, rate limiting, `/metrics` blocked) is in `deploy/nginx/`; backup/restore-verify scripts are in `scripts/ops/`.
- `METRICS_TOKEN` is mandatory in production; don't enable `/docs`, or enable it together with `DOCS_BASIC_AUTH`.

## Security

- JWT pinned to HS256, refresh token rotation, token blacklist in Redis.
- Rate limiting backed by Redis (global per IP + per user on `protect` routes); raw `X-Forwarded-For` is not trusted, configure it with `TRUST_PROXY`.
- CSRF protection for cookie-based endpoints (`refresh-token`, `logout`, `logout-all`) via `Origin`/`Sec-Fetch-Site` checks.
- Uploads are verified by **magic bytes** (JPEG/PNG/PDF); the client-supplied `mimetype` is not trusted.
- Only ACTIVE members may `group:join:room`.
- 1 MB body limit, graceful shutdown, `Helmet`, shared origin list for CORS and Socket.IO.
- Audit log: successful/failed logins (email masked), logout-all, password reset, admin write operations.
- Secret scanning (gitleaks), dependency scanning (`npm audit`) and image scanning (Trivy) in CI.

## Related documentation

| Document | Contents |
|---|---|
| [`docs/runbook.md`](docs/runbook.md) | Release, rollback, backup & restore, infrastructure incidents |
| [`docs/observability.md`](docs/observability.md) | Monitoring architecture, dashboards, SLOs, metric catalog, per-alert runbook |
| [`docs/performance.md`](docs/performance.md) | Measurement methodology, baseline, optimization results, breaking point |
| `docs/openapi/openapi.json` | API contract (OpenAPI 3.0) |

> Note: the runbook and observability documents are currently written in Vietnamese.