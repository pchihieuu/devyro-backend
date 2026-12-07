# Runbook vận hành: release, rollback, khôi phục

Runbook theo từng alert nằm ở [`observability.md`](observability.md#10-runbook-theo-alert). Tài liệu này
bao quát phần còn lại: quy trình phát hành, rollback, sự cố hạ tầng và khôi phục dữ liệu.

## 1. Trước khi release

- [ ] CI xanh: typecheck, build, audit, gitleaks, scan image, validate compose.
- [ ] `git diff` migration mới: có `down()`? Có khoá bảng lớn không (dùng `CREATE INDEX CONCURRENTLY`, `transaction = false`)?
- [ ] Migration theo kiểu **expand/contract**: bản API cũ vẫn chạy được với schema mới (thêm cột/bảng trước, xoá cột ở release sau).
- [ ] Đã chạy `npm run verify` trên staging (DB `*_test`) và smoke test k6 (`k6/scripts/smoke.test.js`).
- [ ] Backup mới nhất < 24h và **restore-verify đã chạy trong 7 ngày gần đây** (xem mục 4).
- [ ] Biến môi trường mới đã có trên production (so `.env.example` với `.env.prod`).

## 2. Quy trình release (Docker)

```bash
export ENV="--env-file .env.prod -f docker-compose.prod.yml"
git pull && API_TAG=$(git rev-parse --short HEAD) docker compose $ENV build api
API_TAG=<tag> docker compose $ENV run --rm migrate          # 1 lần, trước khi đổi API
API_TAG=<tag> docker compose $ENV up -d api                  # api cũ nhận SIGTERM → graceful shutdown
curl -fsS http://127.0.0.1:5000/health/ready                 # phải 200
docker compose $ENV logs -f --since 2m api                   # theo dõi lỗi khởi động
```

Sau release theo dõi **30 phút** (Grafana: RED của API, `HttpRouteHighErrorRatio`, `DbQueryErrors`, Sentry release mới),
rồi 24–48 giờ đầu ở mức cảnh báo thường.

> Render: `npm run start:render` đã gồm `migration:run:prod`. Với bản có nhiều instance, chạy migration bằng
> pre-deploy command riêng thay vì mỗi instance tự migrate.

## 3. Rollback

1. **Quyết định nhanh**: lỗi do code mới → rollback image; lỗi do dữ liệu/migration → xem 3.2.
2. **3.1 Rollback code** (không đụng schema):
   ```bash
   API_TAG=<tag_trước> docker compose $ENV up -d api
   ```
   An toàn khi migration mới chỉ _thêm_ (expand). Đây là lý do mọi migration phải tương thích ngược.
3. **3.2 Rollback migration**: chỉ khi bản API cũ KHÔNG chạy được với schema mới.
   Image production **không có npm** (đã gỡ để hết lỗ hổng trong npm đóng gói sẵn), nên hoàn tác **1 migration cuối** bằng CLI TypeORM, chạy bằng user migrator:
   ```bash
   docker compose $ENV run --rm --entrypoint node migrate node_modules/typeorm/cli.js migration:revert -d dist/config/database.config.js
   ```
   (`npm run migration:revert` chỉ dùng được ở môi trường dev/CI có npm và source TypeScript.)
   không đảo ngược được → khôi phục từ backup (mục 4) thay vì revert.
4. Sau rollback: ghi lại nguyên nhân, mở ticket, không deploy lại cho tới khi có test tái hiện lỗi.

## 4. Backup & khôi phục

- Backup: `scripts/ops/backup-postgres.sh` (cron hằng ngày, xoay vòng `RETENTION_DAYS`, `UPLOAD_CMD` để đẩy ra ngoài máy).
- Kiểm chứng: `scripts/ops/restore-verify.sh` — restore bản mới nhất vào DB tạm rồi xoá; chạy **hàng tuần** và sau mỗi thay đổi schema lớn.
- Mục tiêu đề xuất: **RPO ≤ 24h** (backup ngày) — cần thấp hơn thì bật WAL archiving/PITR; **RTO ≤ 1h** (đã luyện restore).
- Khôi phục thật:
  ```bash
  docker compose $ENV stop api                                   # ngừng ghi
  docker compose $ENV exec -T db createdb -U $DB_USERNAME job_portal_restored
  docker compose $ENV exec -T db pg_restore -U $DB_USERNAME -d job_portal_restored --no-owner < <file.dump>
  # kiểm tra dữ liệu, rồi đổi DB_DATABASE sang bản đã khôi phục (hoặc rename DB) và start lại api
  ```
- Supabase/managed: dùng backup/PITR của nhà cung cấp, vẫn chạy `restore-verify.sh` (MODE=direct) với một bản dump riêng.

## 5. Sự cố hạ tầng (xử lý đầu tiên, chi tiết xem alert tương ứng)

| Triệu chứng            | Kiểm tra                                                     | Xử lý                                                                                                |
| ---------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `/health/ready` 503    | Body chỉ có `degraded`; xem log `api` và `docker compose ps` | Xác định DB/Redis/MQ nào đứt; API tự hồi phục khi kết nối lại                                        |
| Redis down             | `RedisDown`; API vẫn chạy nhưng cache/limit/session degrade  | Khởi động lại Redis; **không** `FLUSHALL` (mất blacklist token + session)                            |
| RabbitMQ backlog / DLQ | `MqMessageDeadLettered`, `RabbitMqDeadLetterQueueNotEmpty`   | Xem message ở DLQ qua management UI (SSH tunnel), sửa nguyên nhân rồi shovel lại về queue gốc        |
| Outbox lag             | `OutboxBacklogHigh/Critical`, `OutboxStuck`                  | Relay có đang chạy? Broker có nhận (`mq_publish_total{result!="ok"}`)? Xem `outbox_events` có `dead` |
| Latency tăng           | `HttpLatencyP95High` → `DbSlowQueries` → `NPlusOneSuspected` | `EXPLAIN (ANALYZE, BUFFERS)` query chậm (`scripts/explain-analyze.sql`)                              |
| Hết kết nối DB         | `PostgresConnectionsNearLimit`                               | Giảm `DB_POOL_MAX` hoặc thêm PgBouncer; tìm transaction treo (`pg_stat_activity`)                    |
| Bị brute force         | `LoginFailureSpike` + log `audit: true` `auth.login` failure | Chặn IP ở Nginx/WAF; kiểm tra rate limit đang hoạt động                                              |

## 6. Trực sự cố

- Người trực & kênh liên lạc: _(điền)_. Alertmanager gửi `critical` → Telegram, `warning` → email (xem `alertmanager/alertmanager.yml`).
- Mỗi sự cố ghi lại: thời điểm, ảnh hưởng, nguyên nhân gốc, cách xử lý, việc phòng ngừa.
