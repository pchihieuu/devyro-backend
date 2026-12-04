time="2026-12-04T03:57:25Z" level=warning msg="Insufficient VUs, reached 10 active VUs and cannot initialize more" executor=constant-arrival-rate scenario=login

# Baseline stress — 2026-12-04T04:04:07.027Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 800  | THINK: 1
- Tổng request: 50613  (103.3 req/s)
- Latency toàn cục: p50 2219ms · p95 6355ms · p99 9679ms · max 24252ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.316%

FAIL apply                n=156    p50=10394 p95=14997 p99=20933 target<600  err=0.64%
FAIL blog_detail          n=2392   p50=8168  p95=10452 p99=17088 target<200  err=0.96%
FAIL employer_jobs        n=836    p50=4357  p95=8713  p99=10543 target<300  err=0.84%
FAIL save_job             n=313    p50=6293  p95=8609  p99=14025 target<400  err=0.64%
FAIL employer_analytics   n=836    p50=4240  p95=7457  p99=9521  target<400  err=0.12%
FAIL jobs_list_auth       n=1204   p50=4096  p95=6981  p99=9870  target<300  err=0.33%
FAIL job_applicants       n=824    p50=4212  p95=6530  p99=9833  target<400  err=0.24%
FAIL saved_jobs           n=1223   p50=4153  p95=6524  p99=9693  target<300  err=0.41%
FAIL company_jobs         n=3088   p50=4111  p95=6418  p99=9916  target<300  err=0.36%
FAIL my_applications      n=1232   p50=4199  p95=6263  p99=9761  target<300  err=0.81%
FAIL notifications        n=1217   p50=4120  p95=5728  p99=9479  target<300  err=0.25%
FAIL login                n=1183   p50=2342  p95=5405  p99=6004  target<800  err=0.51%
FAIL me                   n=1232   p50=2261  p95=5157  p99=7746  target<200  err=0.49%
FAIL job_detail           n=7462   p50=2153  p95=4790  p99=6552  target<200  err=0.16%
FAIL blog_latest          n=2423   p50=2082  p95=3767  p99=5094  target<200  err=0.25%
FAIL company_detail       n=3123   p50=2083  p95=3722  p99=4867  target<200  err=0.06%
FAIL jobs_filter          n=3173   p50=2083  p95=3710  p99=5002  target<300  err=0.25%
FAIL blog_list            n=2443   p50=2137  p95=3649  p99=5100  target<300  err=0.29%
FAIL unread_count         n=1232   p50=2138  p95=3607  p99=5401  target<150  err=0.08%
FAIL blog_categories      n=2422   p50=2033  p95=3516  p99=4843  target<150  err=0.25%
FAIL jobs_list            n=6295   p50=2067  p95=3475  p99=5023  target<300  err=0.37%
FAIL jobs_search          n=6295   p50=2065  p95=3468  p99=5082  target<300  err=0.22%
time="2026-12-04T04:04:07Z" level=error msg="thresholds on metrics 'checks, http_req_duration, http_req_duration{endpoint:apply}, http_req_duration{endpoint:blog_categories}, http_req_duration{endpoint:blog_detail}, http_req_duration{endpoint:blog_latest}, http_req_duration{endpoint:blog_list}, http_req_duration{endpoint:company_detail}, http_req_duration{endpoint:company_jobs}, http_req_duration{endpoint:employer_analytics}, http_req_duration{endpoint:employer_jobs}, http_req_duration{endpoint:job_applicants}, http_req_duration{endpoint:job_detail}, http_req_duration{endpoint:jobs_filter}, http_req_duration{endpoint:jobs_list_auth}, http_req_duration{endpoint:jobs_list}, http_req_duration{endpoint:jobs_search}, http_req_duration{endpoint:login}, http_req_duration{endpoint:me}, http_req_duration{endpoint:my_applications}, http_req_duration{endpoint:notifications}, http_req_duration{endpoint:save_job}, http_req_duration{endpoint:saved_jobs}, http_req_duration{endpoint:unread_count}, http_req_failed' have been crossed"
