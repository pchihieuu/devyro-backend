
# Baseline stress — 2026-12-03T11:57:05.233Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 250  | THINK: 1
- Tổng request: 33895  (69.1 req/s)
- Latency toàn cục: p50 11ms · p95 121ms · p99 266ms · max 867ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.000%

PASS apply                n=145    p50=42    p95=341   p99=456   target<600  err=0.00%
PASS login                n=1036   p50=95    p95=242   p99=370   target<800  err=0.00%
PASS save_job             n=234    p50=21    p95=200   p99=626   target<400  err=0.00%
PASS saved_jobs           n=868    p50=11    p95=177   p99=356   target<300  err=0.00%
PASS employer_analytics   n=523    p50=16    p95=177   p99=329   target<400  err=0.00%
PASS jobs_list_auth       n=867    p50=10    p95=157   p99=436   target<300  err=0.00%
PASS job_applicants       n=523    p50=14    p95=156   p99=350   target<400  err=0.00%
PASS my_applications      n=868    p50=12    p95=152   p99=326   target<300  err=0.00%
PASS employer_jobs        n=523    p50=13    p95=152   p99=536   target<300  err=0.00%
PASS blog_detail          n=1627   p50=16    p95=152   p99=623   target<200  err=0.00%
PASS me                   n=868    p50=10    p95=151   p99=330   target<200  err=0.00%
PASS company_jobs         n=2022   p50=12    p95=122   p99=270   target<300  err=0.00%
PASS blog_list            n=1637   p50=18    p95=121   p99=279   target<300  err=0.00%
PASS notifications        n=868    p50=8     p95=121   p99=355   target<300  err=0.00%
PASS blog_latest          n=1627   p50=12    p95=102   p99=246   target<200  err=0.00%
PASS job_detail           n=4940   p50=8     p95=94    p99=229   target<200  err=0.00%
PASS company_detail       n=2024   p50=7     p95=86    p99=179   target<200  err=0.00%
PASS jobs_filter          n=2035   p50=19    p95=86    p99=212   target<300  err=0.00%
PASS unread_count         n=868    p50=5     p95=86    p99=201   target<150  err=0.00%
PASS jobs_search          n=4078   p50=7     p95=68    p99=164   target<300  err=0.00%
PASS jobs_list            n=4078   p50=7     p95=67    p99=154   target<300  err=0.00%
PASS blog_categories      n=1627   p50=5     p95=57    p99=181   target<150  err=0.00%
