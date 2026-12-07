
# Baseline baseline — 2026-12-03T11:48:53.311Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 60  | THINK: 1
- Tổng request: 8282  (19.7 req/s)
- Latency toàn cục: p50 7ms · p95 58ms · p99 90ms · max 422ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.000%

PASS apply                n=28     p50=28    p95=153   p99=194   target<600  err=0.00%
PASS login                n=439    p50=66    p95=128   p99=223   target<800  err=0.00%
PASS save_job             n=48     p50=13    p95=39    p99=70    target<400  err=0.00%
PASS jobs_filter          n=516    p50=15    p95=33    p99=52    target<300  err=0.00%
PASS employer_analytics   n=121    p50=10    p95=30    p99=78    target<400  err=0.00%
PASS blog_list            n=388    p50=13    p95=30    p99=49    target<300  err=0.00%
PASS my_applications      n=210    p50=7     p95=26    p99=110   target<300  err=0.00%
PASS employer_jobs        n=121    p50=8     p95=24    p99=30    target<300  err=0.00%
PASS blog_detail          n=385    p50=9     p95=24    p99=35    target<200  err=0.00%
PASS jobs_search          n=958    p50=5     p95=22    p99=63    target<300  err=0.00%
PASS job_applicants       n=121    p50=8     p95=21    p99=98    target<400  err=0.00%
PASS jobs_list_auth       n=210    p50=7     p95=21    p99=42    target<300  err=0.00%
PASS blog_latest          n=385    p50=8     p95=20    p99=25    target<200  err=0.00%
PASS saved_jobs           n=210    p50=7     p95=19    p99=38    target<300  err=0.00%
PASS company_jobs         n=496    p50=7     p95=18    p99=30    target<300  err=0.00%
PASS me                   n=210    p50=6     p95=17    p99=34    target<200  err=0.00%
PASS job_detail           n=1167   p50=6     p95=16    p99=33    target<200  err=0.00%
PASS notifications        n=210    p50=4     p95=14    p99=30    target<300  err=0.00%
PASS jobs_list            n=958    p50=5     p95=14    p99=34    target<300  err=0.00%
PASS company_detail       n=497    p50=4     p95=13    p99=26    target<200  err=0.00%
PASS unread_count         n=210    p50=3     p95=9     p99=18    target<150  err=0.00%
PASS blog_categories      n=385    p50=2     p95=8     p99=13    target<150  err=0.00%
