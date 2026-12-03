# Go-live: thay đổi đã áp dụng & việc còn lại

## Đã áp dụng (theo thứ tự ưu tiên)

| # | Thay đổi | File chính |
|---|----------|-----------|
| 1 | Chỉ member ACTIVE mới `group:join:room`; typing group chỉ relay khi socket đã ở trong room | `services/websocket.service.ts` |
| 2 | Socket.IO Redis adapter → chạy nhiều instance không rơi tin; `close()` cho shutdown | `services/websocket.service.ts` |
| 3 | Rate limit dùng Redis store; bỏ tin `X-Forwarded-For` và JWT chưa verify; limiter theo user gắn trong `protect` | `middlewares/rateLimiter.middleware.ts`, `auth.middleware.ts`, `auth.controller.ts` |
| 4 | RabbitMQ publisher confirms (`createConfirmChannel`); retry bằng `<queue>.retry` (TTL → dead-letter về queue gốc) thay vì `setTimeout` trong RAM | `services/message-queue.service.ts` |
| 5 | `DB_SSL=false|verify|no-verify` (+`DB_SSL_CA`), `REDIS_TLS_REJECT_UNAUTHORIZED`, pool timeout 5s, `idle_in_transaction_session_timeout` | `config/database.config.ts`, `redis.config.ts` |
| 6 | Production không mở `/metrics` nếu thiếu `METRICS_TOKEN` (trừ `METRICS_PUBLIC=true`) | `middlewares/metrics.middleware.ts` |
| 7 | Redis `volatile-lru` (không evict session/blacklist/idempotency) | `docker-compose.dev.yml`, `docker-compose.prod.yml` |
| 8 | Image production (stage `build` + `production`, non-root, tini, healthcheck), `.dockerignore` hết `*.ts` | `Dockerfile`, `.dockerignore` |
| 9 | `docker-compose.prod.yml`: không publish port kho dữ liệu, secret bắt buộc (`:?`), log rotation, limit tài nguyên, service `migrate` chạy riêng, monitoring theo profile | `docker-compose.prod.yml`, `.env.prod.example`, `prometheus/prometheus.prod.yml` |
| 10 | `/health/ready` (DB+Redis+MQ, 503 khi shutdown), keep-alive 65s, body limit 1MB, graceful shutdown đúng thứ tự, `uncaughtException` | `app.ts`, `server.ts`, `lifecycle.ts` |
| 11 | Log production: JSON ra stdout; ghi file chỉ khi `LOG_TO_FILE=true` (có rotation) | `utils/logger.ts` |
| 12 | Index `pg_trgm` + partial index (jobs, blog, users); bỏ join thừa ở `jobs.search`; escape wildcard khi tìm user | `migrations/1791000000000-AddSearchAndListIndexes.ts`, repositories |
| 13 | CI: build, `npm audit`, gitleaks, build+scan image (Trivy), validate compose prod; alert publish bao gồm `nack/confirm_timeout/unroutable` | `.github/workflows/ci.yml`, `alerts.rules.yml` |

## Thứ tự deploy đề xuất
1. Đặt biến mới: `METRICS_TOKEN` (và file `prometheus/secrets/metrics_token` cùng giá trị), `DB_SSL`, Redis/RabbitMQ credential.
2. `docker compose ... run --rm migrate` (tạo index CONCURRENTLY, cần quyền `CREATE EXTENSION pg_trgm`).
3. Deploy API. Queue retry mới được khai báo tự động; queue cũ không đổi tham số nên không cần xoá.
4. Chạy `k6/scripts/smoke.test.js` rồi `load.test.js`, so với baseline.

## Lưu ý hành vi thay đổi
- FE: `group:join:room` có thể trả `{ ok: false }` qua ack nếu user chưa là member ACTIVE.
- Rate limit global theo IP (1500/15 phút); giới hạn theo user (600/15 phút) áp dụng ở các route có `protect`.
- Retry message lỗi: 5 lần, cách nhau `MQ_RETRY_DELAY_MS` (mặc định 5s), sau đó vào DLQ.

## Chưa làm / cần quyết định
- Upload: kiểm tra magic bytes (hiện chỉ tin `mimetype` của client); `uploadImagePublic` không cần đăng nhập → cân nhắc captcha/token.
- `user:online`/`user:offline` đang broadcast cho mọi socket (lộ presence); cần FE phối hợp để thu hẹp.
- Socket.IO CORS dùng `CLIENT_URL`, HTTP dùng `CORS_ORIGIN` (chỉ 1 origin) — thống nhất nếu có nhiều domain.
- `/auth/refresh` dùng cookie `SameSite=None` → cân nhắc CSRF token hoặc kiểm tra `Origin`.
- `DB_SSL` mặc định vẫn `no-verify` để không làm hỏng deployment hiện tại; chuyển sang `verify` + CA khi sẵn sàng.
- Postgres: bật `pg_stat_statements`, lịch backup + **thử restore thật**, RPO/RTO, user exporter chỉ-đọc.
- Chưa chạy được ở đây: `docker build`/`compose up`, `promtool`, load test k6 trên dữ liệu thật.
