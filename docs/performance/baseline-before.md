# Baseline baseline — 2026-12-02T04:05:17.240Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 60  | THINK: 1
- Tổng request: 7927  (18.8 req/s)
- Latency toàn cục: p50 44ms · p95 416ms · p99 795ms · max 1582ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.000%

| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Mục tiêu p95 | Lỗi % | Đạt |
|---|---:|---:|---:|---:|---:|---:|:--:|
| jobs_list | 943 | 215 | 785 | 1085 | 300 | 0.00 | ❌ |
| jobs_search | 943 | 108 | 559 | 966 | 300 | 0.00 | ❌ |
| save_job | 59 | 32 | 549 | 911 | 400 | 0.00 | ❌ |
| my_applications | 236 | 136 | 511 | 861 | 300 | 0.00 | ❌ |
| employer_analytics | 117 | 135 | 402 | 646 | 400 | 0.00 | ❌ |
| job_applicants | 117 | 76 | 396 | 837 | 400 | 0.00 | ✅ |
| saved_jobs | 236 | 27 | 319 | 666 | 300 | 0.00 | ❌ |
| apply | 31 | 75 | 303 | 806 | 600 | 0.00 | ✅ |
| login | 439 | 82 | 289 | 497 | 800 | 0.00 | ✅ |
| blog_detail | 353 | 23 | 223 | 435 | 200 | 0.00 | ❌ |
| me | 236 | 11 | 222 | 458 | 200 | 0.00 | ❌ |
| blog_list | 356 | 23 | 220 | 428 | 300 | 0.00 | ✅ |
| job_detail | 1179 | 14 | 201 | 460 | 200 | 0.00 | ❌ |
| employer_jobs | 117 | 18 | 189 | 572 | 300 | 0.00 | ✅ |
| jobs_filter | 481 | 31 | 186 | 345 | 300 | 0.00 | ✅ |
| blog_latest | 353 | 16 | 174 | 326 | 200 | 0.00 | ✅ |
| notifications | 236 | 10 | 144 | 714 | 300 | 0.00 | ✅ |
| company_jobs | 448 | 12 | 138 | 429 | 300 | 0.00 | ✅ |
| company_detail | 449 | 7 | 107 | 277 | 200 | 0.00 | ✅ |
| unread_count | 236 | 7 | 104 | 355 | 150 | 0.00 | ✅ |
| blog_categories | 353 | 7 | 78 | 224 | 150 | 0.00 | ✅ |
