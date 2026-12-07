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

### Đợt 2 (hoàn tất các mục còn lại của checklist)

| # | Thay đổi | File chính |
|---|----------|-----------|
| 14 | Upload kiểm tra **magic bytes** (JPEG/PNG/PDF), ghi đè `mimetype` bằng loại đã xác thực; lệch → 400 | `utils/file-signature.util.ts`, `middlewares/upload.middleware.ts` |
| 15 | JWT pin thuật toán HS256 khi ký và verify (chặn `alg=none`/HS512) | `utils/token.utils.ts` |
| 16 | CORS/Socket.IO dùng chung danh sách origin (`CORS_ORIGIN` nhiều giá trị, ngăn cách dấu phẩy) | `utils/origins.util.ts`, `app.ts`, `websocket.service.ts` |
| 17 | Chống CSRF cho endpoint dùng cookie (`refresh-token`, `logout`, `logout-all`): kiểm tra `Origin`/`Sec-Fetch-Site` | `middlewares/trusted-origin.middleware.ts`, `routes/auth.route.ts` |
| 18 | `TRUST_PROXY` cấu hình được (số hop/CIDR); `WS_PRESENCE_BROADCAST=false` để tắt broadcast online/offline | `app.ts`, `websocket.service.ts` |
| 19 | Audit log có cấu trúc (`audit: true`): login thành công/thất bại (email đã che), logout-all, reset password, thao tác ghi của admin | `utils/audit.util.ts`, `auth.controller.ts`, `admin.middleware.ts` |
| 20 | Cảnh báo cấu hình yếu ở production (JWT secret <32 ký tự/trùng nhau, thiếu `CORS_ORIGIN`); `ENV_STRICT=true` để dừng khởi động | `config/env.config.ts` |
| 21 | Khai báo 9 index mới trong entity (`synchronize: false`) → không bị lệch schema; `migrationsTransactionMode: "each"` để migration `CONCURRENTLY` chạy được; `down()` đã test | `entities/*`, `database.config.ts`, migration |
| 22 | Nginx mẫu (TLS, WebSocket, gzip, rate limit lớp 2, chặn `/metrics`), backup/restore-verify Postgres, SQL tách role (app/migrator/exporter), user migration riêng trong compose | `deploy/nginx/`, `scripts/ops/`, `docker-compose.prod.yml` |
| 23 | Runbook release, rollback, khôi phục dữ liệu, xử lý sự cố hạ tầng | `docs/runbook.md` |
| 24 | Suite `hardening` (23 kiểm tra) trong `npm run verify` | `scripts/verify/suites/14-hardening.ts` |
| 25 | Sửa suite `analytics`: `findRecentApplications` dùng `.limit()` thay `.take()` (join ManyToOne không nhân dòng) → 1 query thay vì 2; dashboard nhà tuyển dụng còn 5 query. Thêm job CI `integration` chạy `npm run verify` trên Postgres 16 + Redis 7 (183 kiểm tra) | `repositories/analytics.repository.ts`, `.github/workflows/ci.yml` |
| 26 | **Bước 2 – baseline:** script seed dữ liệu giả (`npm run seed:load`, 16 giây cho 60k job / 250k đơn) và kịch bản k6 `baseline.test.js` (người dùng thật: think time, token dùng lại, mỗi VU một IP, 21 endpoint, mục tiêu p95 theo từng endpoint) | `scripts/seed/seed-load-data.ts`, `k6/scripts/baseline.test.js` |
| 27 | **Bước 3 – tối ưu theo số đo:** danh sách/tìm kiếm job bỏ `DISTINCT`+`COUNT(DISTINCT)`; đơn của tôi và job đã lưu phân trang 2 bước; 4 index mới (applications ×2, saved_jobs, jobs list có tie-breaker). Kết quả: 12/21 → **21/21** endpoint đạt mục tiêu, p95 toàn cục 416 → 80ms | `repositories/*`, `migrations/1791100000000-*`, `docs/performance.md` |
| 28 | Suite `pagination` (22 kiểm tra) vào `npm run verify` (nay 205 kiểm tra / 15 suite) | `scripts/verify/suites/15-pagination.ts` |
| 29 | **Tối ưu đợt 2:** `bcrypt` native (dự phòng bcryptjs), cache Redis số đếm danh sách job (có invalidate), tra cứu `isSaved`/`applicationStatus` theo trang, `?summary=true`. Stress 250 VU: p95 563 → 121ms, 1/21 → 22/22 endpoint đạt mục tiêu | `utils/password.utils.ts`, `services/cache.service.ts`, `services/job.service.ts`, `docs/performance.md` |
| 30 | Suite `cache-perf` (29 kiểm tra; nay 234 kiểm tra / 16 suite). Biến mới: `CACHE_ENABLED`, `CACHE_JOB_COUNT_TTL_S`, `CACHE_OP_TIMEOUT_MS` | `scripts/verify/suites/16-cache-perf.ts`, `.env*.example` |
| 31 | **Sửa CI:** (a) `trivy-action@0.28.0` không tồn tại (tag có tiền tố `v`) → ghim commit SHA `v0.36.0`; (b) `npm audit` fail vì 43 lỗ hổng → `npm audit fix` + nâng `cloudinary` 1.41→2.11, `nodemailer` 7→10; (c) Trivy chạy được và báo 41 lỗ hổng: 10 ở `multer` 1.x → nâng 2.5.0, 31 ở **npm đóng gói sẵn trong image `node`** → gỡ npm/npx/corepack/yarn khỏi image production, `migrate` gọi CLI TypeORM bằng `node`; (d) `openapi:check` so sánh **nội dung JSON** thay vì văn bản, vì Prettier viết lại `openapi.json` (mảng một dòng) làm so sánh văn bản luôn lệch; thêm Dependabot | `.github/workflows/ci.yml`, `.github/dependabot.yml`, `Dockerfile`, `docker-compose.prod.yml`, `scripts/openapi-generate.ts`, `package*.json` |

## Chính sách dependency (npm audit)

CI chặn khi có lỗ hổng **high/critical** trong dependency production (`npm audit --omit=dev --audit-level=high`). Hiện còn **24 moderate**,
được theo dõi (Dependabot) nhưng không chặn:

- **`@sentry/node` 9.x → 11.x** (kéo theo chuỗi `@opentelemetry/*`, `minimatch`): sửa cần nâng 2 major và Node ≥ 20.19. Phơi nhiễm thấp:
  lỗi OpenTelemetry là cấp phát bộ nhớ không giới hạn khi parse header `baggage` (bị chặn bởi giới hạn header 16KB của Node), `minimatch` ReDoS cần
  pattern do kẻ tấn công điều khiển (app không nhận pattern từ người dùng). Nên nâng riêng, kèm kiểm tra khởi tạo Sentry/tracing.
- **`npm audit` và Trivy không trùng nhau:** `npm audit` không báo `multer` 1.x (10 lỗ hổng DoS) nhưng Trivy thì có, và Trivy còn quét cả npm đóng gói sẵn trong image. Giữ cả hai cổng.
- **`node-cron` 3.x → 4.x** (qua `uuid`): lỗi chỉ xảy ra khi truyền `buf` cho `uuid` v3/v5/v6, node-cron không dùng như vậy.
- `@types/nodemailer` đang ở 7.x trong khi `nodemailer` là 10.x (typecheck vẫn sạch); cập nhật cùng lúc khi có bản types tương ứng.
- **Đã chuyển sang Node 22 LTS** (Dockerfile, CI, `engines`, `.node-version`) vì Node 20 hết hỗ trợ từ 04/2026 và một số dev dependency (OpenAPI) yêu cầu ≥ 22.19. Toàn bộ `verify` (234 kiểm tra) và mọi số đo hiệu năng trong `docs/performance.md` được chạy trên Node 22; `verify` cũng đã pass trên Node 20.20. Chưa chạy `docker build` thật (sandbox không có Docker).

## Thứ tự deploy đề xuất
1. Đặt biến mới: `METRICS_TOKEN` (và file `prometheus/secrets/metrics_token` cùng giá trị), `DB_SSL`, Redis/RabbitMQ credential.
2. `docker compose ... run --rm migrate` (tạo index CONCURRENTLY, cần quyền `CREATE EXTENSION pg_trgm`; 2 migration index mới tổng cộng vài giây trên 250k đơn, không khóa ghi).
3. Deploy API. Queue retry mới được khai báo tự động; queue cũ không đổi tham số nên không cần xoá.
4. Chạy `k6/scripts/smoke.test.js` rồi `load.test.js`, so với baseline.

## Lưu ý hành vi thay đổi
- FE: `group:join:room` có thể trả `{ ok: false }` qua ack nếu user chưa là member ACTIVE.
- Rate limit global theo IP (1500/15 phút); giới hạn theo user (600/15 phút) áp dụng ở các route có `protect`.
- Retry message lỗi: 5 lần, cách nhau `MQ_RETRY_DELAY_MS` (mặc định 5s), sau đó vào DLQ.

## Còn lại / cần quyết định
- `uploadImagePublic` vẫn không cần đăng nhập (đã có magic bytes + limiter theo IP thật + Redis): cân nhắc captcha nếu bị lạm dụng.
- `DB_SSL` mặc định vẫn `no-verify` để không làm hỏng deployment hiện tại; chuyển `verify` + CA khi sẵn sàng.
- Presence: mặc định vẫn broadcast toàn bộ; muốn thu hẹp theo bạn bè/đồng group cần FE phối hợp.
- Backup: đặt cron, đặt `UPLOAD_CMD` đẩy ra ngoài máy, và **chạy `restore-verify.sh` ít nhất một lần trước go-live**.
- Chưa chạy được ở môi trường soạn thảo: `docker build`/`compose up`, `promtool`, load test k6 trên dữ liệu thật, RabbitMQ thật (mới test bằng amqplib giả).
