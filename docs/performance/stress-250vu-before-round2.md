
# Baseline stress — 2026-12-03T05:58:58.539Z

- BASE_URL: http://localhost:5000  | PEAK VUs: 250  | THINK: 1
- Tổng request: 31962  (65.2 req/s)
- Latency toàn cục: p50 100ms · p95 563ms · p99 956ms · max 2479ms
- Tỷ lệ lỗi (4xx/5xx không mong đợi): 0.000%

FAIL apply                n=144    p50=251   p95=2003  p99=2358  target<600  err=0.00%
FAIL save_job             n=216    p50=182   p95=1147  p99=1452  target<400  err=0.00%
FAIL blog_detail          n=1532   p50=99    p95=1122  p99=1671  target<200  err=0.00%
FAIL job_applicants       n=487    p50=153   p95=935   p99=1138  target<400  err=0.00%
FAIL employer_jobs        n=487    p50=168   p95=904   p99=1102  target<300  err=0.00%
FAIL employer_analytics   n=487    p50=151   p95=839   p99=1173  target<400  err=0.00%
FAIL my_applications      n=961    p50=125   p95=771   p99=1095  target<300  err=0.00%
FAIL saved_jobs           n=961    p50=114   p95=756   p99=1018  target<300  err=0.00%
FAIL notifications        n=961    p50=65    p95=709   p99=950   target<300  err=0.00%
FAIL company_jobs         n=1907   p50=104   p95=684   p99=950   target<300  err=0.00%
FAIL me                   n=961    p50=136   p95=590   p99=745   target<200  err=0.00%
FAIL job_detail           n=4788   p50=95    p95=510   p99=886   target<200  err=0.00%
FAIL jobs_search          n=3827   p50=147   p95=480   p99=645   target<300  err=0.00%
FAIL unread_count         n=961    p50=61    p95=479   p99=622   target<150  err=0.00%
FAIL blog_list            n=1543   p50=105   p95=453   p99=625   target<300  err=0.00%
PASS login                n=1036   p50=101   p95=450   p99=638   target<800  err=0.00%
FAIL jobs_filter          n=1891   p50=97    p95=411   p99=534   target<300  err=0.00%
FAIL company_detail       n=1910   p50=81    p95=407   p99=502   target<200  err=0.00%
FAIL blog_latest          n=1533   p50=82    p95=386   p99=510   target<200  err=0.00%
FAIL jobs_list            n=3827   p50=81    p95=383   p99=518   target<300  err=0.00%
FAIL blog_categories      n=1533   p50=40    p95=332   p99=467   target<150  err=0.00%
time="2026-12-03T05:58:58Z" level=error msg="thresholds on metrics 'http_req_duration, http_req_duration{endpoint:apply}, http_req_duration{endpoint:blog_categories}, http_req_duration{endpoint:blog_detail}, http_req_duration{endpoint:blog_latest}, http_req_duration{endpoint:blog_list}, http_req_duration{endpoint:company_detail}, http_req_duration{endpoint:company_jobs}, http_req_duration{endpoint:employer_analytics}, http_req_duration{endpoint:employer_jobs}, http_req_duration{endpoint:job_applicants}, http_req_duration{endpoint:job_detail}, http_req_duration{endpoint:jobs_filter}, http_req_duration{endpoint:jobs_list}, http_req_duration{endpoint:jobs_search}, http_req_duration{endpoint:me}, http_req_duration{endpoint:my_applications}, http_req_duration{endpoint:notifications}, http_req_duration{endpoint:save_job}, http_req_duration{endpoint:saved_jobs}, http_req_duration{endpoint:unread_count}' have been crossed"
