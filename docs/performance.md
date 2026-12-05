# Hiệu năng API: phương pháp, baseline và kết quả tối ưu

Tài liệu này ghi lại **cách đo**, **số đo trước/sau** và **việc còn lại** để mọi người chạy lại và so sánh được.

> **Lưu ý về môi trường đo.** Các số dưới đây đo trong sandbox **1 vCPU / 4GB RAM**, nơi k6, Node, Postgres, Redis và
> RabbitMQ *cùng chia một core*. Con số tuyệt đối vì vậy bị phóng đại so với server thật; **tỷ lệ cải thiện** và
> **hình dạng query** (EXPLAIN) mới là thứ đáng tin. Hãy chạy lại đúng các kịch bản này trên staging để lấy baseline chính thức.

## 1. Chạy lại

```bash
# 1) Schema + dữ liệu giả (DB phải có tên kết thúc _test hoặc _loadtest)
export DB_HOST=… DB_PORT=5432 DB_USERNAME=… DB_PASSWORD=… DB_DATABASE=job_portal_test
npm run migration:run
npm run seed:load -- --reset            # ~16 giây; --scale=0.1 cho bản nhỏ, --scale=2 cho bản lớn

# 2) API ở chế độ production, 1 instance (TRUST_PROXY=1: mỗi VU của k6 có IP riêng qua X-Forwarded-For)
npm run build && NODE_ENV=production TRUST_PROXY=1 node --max-old-space-size=384 dist/server.js

# 3) k6 (>= 0.50). Kết quả ghi vào k6/results/<profile>-<thời gian>.{md,json}
k6 run -e PROFILE=smoke    -e PEAK=10 k6/scripts/baseline.test.js     # 1 phút, kiểm tra kịch bản
k6 run -e PROFILE=baseline -e PEAK=60 k6/scripts/baseline.test.js     # ~7 phút: baseline chính thức
k6 run -e PROFILE=stress   -e PEAK=200 k6/scripts/baseline.test.js    # tìm điểm gãy
```

Trên staging **đứng sau Nginx**, Nginx ghi đè `X-Forwarded-For` nên IP giả của k6 không có tác dụng: chạy k6 thẳng vào cổng
của app (hoặc tạm nới rate limit) để mỗi VU không bị gom chung một IP.

Bật `pg_stat_statements` để biết query nào tốn nhất: `SELECT … FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15`
(cần `shared_preload_libraries = 'pg_stat_statements'` rồi restart Postgres).

## 2. Dữ liệu và kịch bản

**Dữ liệu seed** (`scripts/seed/seed-load-data.ts`): 20.001 user (1.500 employer, 18.500 jobseeker), 1.500 công ty,
60.000 job (~85% đang mở, rải 180 ngày, mô tả dài như thật), ~250.000 đơn ứng tuyển (job "nóng" nhận nhiều đơn hơn theo
phân phối lũy thừa), 60.000 job đã lưu, 300.000 thông báo, 1.500 bài blog. Tài khoản: `loadtest-seeker-{1..18500}@loadtest.dev`,
`loadtest-employer-{1..1500}@loadtest.dev`, mật khẩu `LoadTest@123`.

**Kịch bản** (`k6/scripts/baseline.test.js`) mô phỏng người dùng thật chứ không bắn request liên tục: think time 1–8 giây,
token đăng nhập một lần rồi dùng lại, mỗi VU một IP. Bốn nhóm chạy song song:
khách duyệt (70% VU: danh sách/tìm kiếm/lọc job, chi tiết job, công ty, blog), ứng viên (22%: hồ sơ, đơn của tôi, job đã lưu,
thông báo, lưu job, ứng tuyển kèm `Idempotency-Key`), nhà tuyển dụng (8%: job của tôi, analytics, danh sách ứng viên),
và đăng nhập mới ở 1 lần/giây để đo riêng chi phí bcrypt.

**Mục tiêu đề xuất** (p95, chỉnh theo SLO thực tế): đọc công khai 150–300ms (chi tiết 200ms), đọc có xác thực 150–400ms,
ghi (ứng tuyển, lưu job) 400–600ms, đăng nhập 800ms (bcrypt tốn CPU); toàn cục p95 < 400ms, p99 < 1s, lỗi < 0,1%.
Danh sách đầy đủ ở hằng `TARGETS` trong script; mỗi endpoint là một threshold riêng.

## 3. Baseline (trước tối ưu)

60 VU đỉnh, 7,5 phút, 1 instance: 7.927 request, 18,8 req/s, **0% lỗi**, nhưng **chỉ 12/21 endpoint đạt mục tiêu**.
Latency toàn cục p50 44ms · p95 416ms · p99 795ms · max 1.582ms.

Nguyên nhân (từ `pg_stat_statements` + `EXPLAIN (ANALYZE, BUFFERS)`):

1. **Danh sách/tìm kiếm job** — `take/skip` kèm join khiến TypeORM chạy `SELECT DISTINCT … FROM (SELECT <mọi cột kể cả
   description/requirement> …)`, tức DISTINCT + sort toàn bộ hàng rộng: ~165ms/lần. Cộng `COUNT(DISTINCT job.id)` có join
   (~65ms). Riêng 2 query này là ~230ms DB time cho mỗi lần xem danh sách.
2. **Index `jobs` mình thêm trước đó chưa đủ** — phân trang cần `ORDER BY createdAt DESC, id ASC` (id là tie-breaker) nên
   index chỉ có `createdAt` vẫn buộc Postgres đọc + sort ~51.000 dòng.
3. **`applications` không có index phụ nào ngoài khóa chính** — truy vấn theo ứng viên / theo job (đơn của tôi, kiểm tra đã
   ứng tuyển, danh sách ứng viên, analytics nhà tuyển dụng) đều seq scan ~250k dòng: 25–110ms mỗi lần.
4. **`saved_jobs`** — index hiện có bắt đầu bằng `jobId` nên truy vấn theo `jobseekerId` không dùng được.

## 4. Thay đổi đã áp dụng

| Thay đổi | File |
|---|---|
| `jobs.search`: `offset/limit` + tie-breaker `id` thay `skip/take`; đếm bằng `COUNT(*)` không join, chạy song song với query dữ liệu | `repositories/job.repository.ts` |
| Đơn của tôi / job đã lưu: phân trang 2 bước (lấy id của trang → nạp quan hệ cho ≤ `limit` id), đếm không join | `repositories/application.repository.ts`, `savedJob.repository.ts` |
| Index: `applications(applicantId, createdAt DESC, id DESC)`, `applications(jobId, createdAt DESC, id DESC)`, `saved_jobs(jobseekerId, createdAt DESC, id DESC)` (đều partial `deletedAt IS NULL`), `jobs(createdAt DESC, id)` (partial: đang mở); thay `IDX_jobs_open_created` | `migrations/1791100000000-AddApplicationAndFeedIndexes.ts` + khai báo `synchronize:false` trong entity |
| Suite `pagination` (22 kiểm tra): thứ tự, tổng số, trang cuối/vượt quá, trùng `createdAt`, quan hệ, số query | `scripts/verify/suites/15-pagination.ts` |

Migration tạo index bằng `CONCURRENTLY` (7 giây với 250k đơn, không khóa ghi). Dữ liệu trả về **không đổi**: các kiểm tra hành vi
của suite mới cũng pass trên code cũ; chỉ riêng kiểm tra "≤ 2 query" của tìm kiếm job (3 → 2) fail trên code cũ.

## 5. Kết quả sau tối ưu (cùng kịch bản, cùng dữ liệu)

8.324 request, 19,8 req/s, **0% lỗi**, **21/21 endpoint đạt mục tiêu**.
Latency toàn cục: p50 **44 → 9ms** · p95 **416 → 80ms** · p99 **795 → 132ms** · max **1.582 → 292ms**.

| Endpoint | p50 (ms) | p95 (ms) | p99 (ms) | Mục tiêu p95 |
|---|---:|---:|---:|---:|
| jobs_list | 215 → 9 | 785 → 63 | 1085 → 110 | 300 |
| jobs_search | 108 → 25 | 559 → 115 | 966 → 166 | 300 |
| save_job | 32 → 13 | 549 → 84 | 911 → 133 | 400 |
| my_applications | 136 → 8 | 511 → 31 | 861 → 88 | 300 |
| employer_analytics | 135 → 10 | 402 → 70 | 646 → 113 | 400 |
| job_applicants | 76 → 9 | 396 → 68 | 837 → 117 | 400 |
| saved_jobs | 27 → 7 | 319 → 59 | 666 → 98 | 300 |
| apply | 75 → 26 | 303 → 99 | 806 → 172 | 600 |
| login | 82 → 75 | 289 → 118 | 497 → 221 | 800 |
| blog_detail | 23 → 9 | 223 → 32 | 435 → 104 | 200 |
| me | 11 → 7 | 222 → 73 | 458 → 139 | 200 |
| blog_list | 23 → 13 | 220 → 63 | 428 → 108 | 300 |
| job_detail | 14 → 6 | 201 → 41 | 460 → 93 | 200 |
| employer_jobs | 18 → 9 | 189 → 66 | 572 → 83 | 300 |
| jobs_filter | 31 → 17 | 186 → 80 | 345 → 143 | 300 |
| blog_latest | 16 → 8 | 174 → 54 | 326 → 119 | 200 |
| notifications | 10 → 4 | 144 → 16 | 714 → 29 | 300 |
| company_jobs | 12 → 7 | 138 → 56 | 429 → 109 | 300 |
| company_detail | 7 → 5 | 107 → 35 | 277 → 79 | 200 |
| unread_count | 7 → 3 | 104 → 15 | 355 → 41 | 150 |
| blog_categories | 7 → 2 | 78 → 13 | 224 → 28 | 150 |

DB time trung bình mỗi lần xem danh sách job mặc định: **~230ms → ~5,5ms** (query dữ liệu 164 → 1,2ms; đếm 66 → 4,3ms).
Báo cáo gốc của hai lần chạy: `docs/performance/baseline-before.md`, `baseline-after.md`.

## 6. Giới hạn của phép đo (cần biết trước khi tin con số)

- Sandbox 1 vCPU dùng chung; tải chỉ ~20 req/s (60 VU có think time) — **chưa phải tải bão hòa**. Chưa chạy profile `stress`
  nên chưa biết điểm gãy và cách hệ thống suy giảm khi quá tải.
- Một instance, dữ liệu seed có phân phối giả định (xem mục 2); dữ liệu thật có thể lệch hơn (ví dụ vài công ty rất lớn).
- Kịch bản chưa gồm: group chat/WebSocket, upload file, forgot-password, các trang admin. Outbox + RabbitMQ thật chỉ được kiểm
  chứng ở mức kết nối/topology (retry queue được khai báo, 0 message tồn, DLQ rỗng) chứ chưa chịu tải chat.

## 7. Đợt tối ưu 2 (theo profile CPU của Node)

Sau đợt 1, DB không còn là nút cổ chai. Profile V8 (`--cpu-prof`, tải bão hòa 200 VU, THINK=0,5, máy 1 vCPU), tính trên thời gian Node bận:
ghi socket ~37% · **bcryptjs ~19%** · TypeORM ~10% · GC ~6% · DB/pg gần như không đáng kể. Profile lấy lúc hệ thống quá tải nên
tỷ trọng ghi socket có thể bị phóng đại.

| Thay đổi | Ghi chú đo được |
|---|---|
| `bcrypt` native thay `bcryptjs` (dự phòng về bcryptjs nếu không tải được binary) | 16 đăng nhập đồng thời: bcryptjs **chặn event loop 1.216ms liên tục** (timer 5ms chỉ chạy 1 lần), native trễ tối đa 13ms. Mỗi lần hash: 59,6ms vs 73,5ms (chỉ nhanh hơn ~19% trên 1 core; lợi ích chính là không chặn request khác). Hash hai thư viện tương thích hai chiều, không cần migrate mật khẩu |
| Cache Redis cho **tổng số job khớp bộ lọc** (`services/cache.service.ts`), TTL 60s, invalidate khi tạo/sửa/xoá/đóng job | Cache-aside + single-flight + TTL jitter ±10% + timeout 150ms + cầu dao (3 lỗi liên tiếp → bỏ qua cache 10s). Redis lỗi/treo/dữ liệu hỏng đều vẫn trả đúng dữ liệu từ DB |
| Danh sách job khi đã đăng nhập chỉ tra `isSaved`/`applicationStatus` cho **10 job của trang** | Trước đây tải toàn bộ job đã lưu + toàn bộ đơn của người dùng mỗi lần xem. Có test: thêm 12 bản ghi lịch sử vẫn ≤ 3 query |
| `?summary=true` (tùy chọn, mặc định giữ nguyên hợp đồng cũ) bỏ `description`/`requirement` khỏi danh sách | Body 1 trang 10 job: **26.966 → 5.586 byte (−79%)**. **Không thấy cải thiện độ trễ** ở lần đo này (p95 123ms vs 121ms) — lợi ích đã đo chỉ là băng thông |

**Kết quả** (cùng kịch bản, cùng dữ liệu; báo cáo gốc trong `docs/performance/`):

| Stress 250 VU | Trước đợt 2 | Sau đợt 2 | Sau + `summary=true` |
|---|---:|---:|---:|
| Throughput (req/s) | 65,2 | 69,1 | — |
| p50 / p95 / p99 (ms) | 100 / 563 / 956 | **11 / 121 / 266** | — / 123 / — |
| max (ms) | 2.479 | 867 | — |
| Lỗi | 0% | 0% | 0% |
| Endpoint đạt mục tiêu | 1/21 | **22/22** | 22/22 |

Baseline 60 VU: p95 80 → **58ms**, p99 132 → **90ms**; `jobs_list` p95 63 → 14ms, `jobs_search` 115 → 22ms; thêm endpoint `jobs_list_auth` (p95 ≈ 21ms).

**Lưu ý khi đọc kết quả.** (1) Ba thay đổi (cache số đếm, tra cứu theo trang, bcrypt native) được đo cùng lúc nên chưa tách được đóng góp riêng.
(2) Kịch bản đợt 2 có thêm `jobs_list_auth` nên không hoàn toàn cùng tập request với đợt 1. (3) Sandbox 1 vCPU; ở 250 VU hệ thống sau tối ưu
không còn bão hòa (p50 11ms), tức là mức tải này chưa chạm điểm gãy. (4) Cache số đếm có thể lệch tối đa một TTL (60s) nếu job bị đổi ngoài các
hàm đã gắn invalidate; với nhiều instance, invalidate lan sang instance khác trong ≤ 2 giây.

### Điểm gãy (stress 800 VU, sau đợt 2)

| | 250 VU | 800 VU |
|---|---:|---:|
| Throughput (req/s) | 69,1 | 103,3 |
| p50 / p95 / p99 (ms) | 11 / 121 / 266 | **2.219 / 6.355 / 9.679** |
| max (ms) | 867 | 24.252 |
| Lỗi | 0% | 0,32% |
| Endpoint đạt mục tiêu | 22/22 | 0/22 |

Điểm gãy nằm **giữa 250 và 800 VU**; throughput bão hòa quanh **~100 req/s** trên máy 1 vCPU dùng chung. Cách suy giảm: độ trễ tăng *đồng đều*
ở mọi endpoint (kể cả `blog_categories` p50 ~2s) — dấu hiệu tranh chấp CPU/hàng đợi chứ không phải một query cụ thể. Lỗi (0,3%) đều là
`timeout exceeded when trying to connect`: request không lấy được kết nối trong pool DB (`max` 10, `connectionTimeoutMillis` 5s — chủ đích fail-fast,
thay cho việc chờ vô hạn). Tiến trình API không crash và `/health/ready` vẫn `ok` sau đợt tải; mình **chưa kiểm tra tính nhất quán dữ liệu** sau overload.

Cần đọc kèm: k6 với 800 VU chạy cùng một core nên tự nó chiếm đáng kể CPU, và trong lúc chạy mình có làm vài việc nhẹ khác trên máy (typecheck, sinh tài liệu),
nên đây là chỉ báo định tính chứ không phải thông số công suất. Muốn con số công suất: chạy k6 từ máy riêng và lặp ở 400/500/600 VU trên staging.

## 8. Việc còn lại

1. **Xác định công suất chính xác**: lặp stress ở 400/500/600 VU trên staging từ máy k6 riêng (sandbox chỉ cho biết điểm gãy nằm giữa 250 và 800 VU). Khi gần ngưỡng, cân nhắc `DB_POOL_MAX` (hiện 10) và số instance.
2. **Chạy lại baseline trên staging** để có số liệu chính thức (sandbox chỉ cho tỷ lệ cải thiện).
3. Truy vấn **danh sách blog** vẫn dùng mẫu `SELECT DISTINCT` của TypeORM (join tags → cần phân trang 2 bước như applications); ~3ms trên 1.500 bài, chưa đau.
4. Truy vấn **đếm theo nhiều điều kiện** (category + type + level + location) ~10ms và hit rate cache thấp hơn vì nhiều tổ hợp.
5. Cân nhắc cache thêm dữ liệu đọc nhiều, ít đổi (`blogs/categories`, `blogs/latest`, chi tiết công ty) — hiện đã nhanh (p95 < 60ms) nên ưu tiên thấp.
6. Phân trang offset sâu (`page` lớn) tăng dần chi phí; cân nhắc keyset/cursor cho danh sách rất lớn.
