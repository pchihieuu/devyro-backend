
# Baseline stress — 2026-12-03T12:05:17.290Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 250  | THINK: 1
- Tổng request: 33721  (68.8 req/s)
- Latency toàn cục: p50 10ms · p95 123ms · p99 276ms · max 1451ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.000%

PASS apply                n=107    p50=32    p95=267   p99=733   target<600  err=0.00%
PASS login                n=1036   p50=95    p95=262   p99=365   target<800  err=0.00%
PASS save_job             n=210    p50=25    p95=247   p99=450   target<400  err=0.00%
PASS employer_jobs        n=517    p50=13    p95=166   p99=422   target<300  err=0.00%
PASS my_applications      n=869    p50=11    p95=165   p99=342   target<300  err=0.00%
PASS employer_analytics   n=517    p50=16    p95=157   p99=363   target<400  err=0.00%
PASS me                   n=869    p50=10    p95=156   p99=385   target<200  err=0.00%
PASS saved_jobs           n=869    p50=11    p95=155   p99=413   target<300  err=0.00%
PASS jobs_list_auth       n=869    p50=10    p95=150   p99=309   target<300  err=0.00%
PASS blog_detail          n=1585   p50=16    p95=147   p99=409   target<200  err=0.00%
PASS job_applicants       n=517    p50=12    p95=137   p99=334   target<400  err=0.00%
PASS company_jobs         n=2052   p50=11    p95=128   p99=310   target<300  err=0.00%
PASS blog_list            n=1594   p50=19    p95=118   p99=255   target<300  err=0.00%
PASS blog_latest          n=1585   p50=12    p95=109   p99=239   target<200  err=0.00%
PASS company_detail       n=2052   p50=7     p95=104   p99=229   target<200  err=0.00%
PASS notifications        n=869    p50=8     p95=103   p99=340   target<300  err=0.00%
PASS job_detail           n=4965   p50=8     p95=99    p99=234   target<200  err=0.00%
PASS jobs_filter          n=1982   p50=19    p95=97    p99=220   target<300  err=0.00%
PASS unread_count         n=869    p50=5     p95=88    p99=259   target<150  err=0.00%
PASS jobs_search          n=4097   p50=6     p95=76    p99=172   target<300  err=0.00%
PASS jobs_list            n=4097   p50=6     p95=74    p99=188   target<300  err=0.00%
PASS blog_categories      n=1585   p50=5     p95=66    p99=170   target<150  err=0.00%
