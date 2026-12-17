# Stress Test Baseline Report

**Baseline Date:** 2026-12-03 12:05:17 UTC

## 1. Test Configuration

| Parameter | Value |
|---|---|
| Base URL | `http://localhost:5000` |
| Peak Virtual Users (VUs) | 250 |
| Think Time | 1 |
| Total Requests | 33,721 |
| Throughput | 68.8 req/s |

## 2. Overall Performance

| Metric | Result |
|---|---:|
| P50 Latency | 10 ms |
| P95 Latency | 123 ms |
| P99 Latency | 276 ms |
| Max Latency | 1,451 ms |
| Unexpected Error Rate (4xx/5xx) | 0.000% |

## 3. Endpoint Performance

All latency values are measured in milliseconds (ms).

| Status | Endpoint | Requests | P50 | P95 | P99 | Target (P95) | Error Rate |
|:---:|---|---:|---:|---:|---:|---:|---:|
| PASS | `apply` | 107 | 32 | 267 | 733 | < 600 | 0.00% |
| PASS | `login` | 1,036 | 95 | 262 | 365 | < 800 | 0.00% |
| PASS | `save_job` | 210 | 25 | 247 | 450 | < 400 | 0.00% |
| PASS | `employer_jobs` | 517 | 13 | 166 | 422 | < 300 | 0.00% |
| PASS | `my_applications` | 869 | 11 | 165 | 342 | < 300 | 0.00% |
| PASS | `employer_analytics` | 517 | 16 | 157 | 363 | < 400 | 0.00% |
| PASS | `me` | 869 | 10 | 156 | 385 | < 200 | 0.00% |
| PASS | `saved_jobs` | 869 | 11 | 155 | 413 | < 300 | 0.00% |
| PASS | `jobs_list_auth` | 869 | 10 | 150 | 309 | < 300 | 0.00% |
| PASS | `blog_detail` | 1,585 | 16 | 147 | 409 | < 200 | 0.00% |
| PASS | `job_applicants` | 517 | 12 | 137 | 334 | < 400 | 0.00% |
| PASS | `company_jobs` | 2,052 | 11 | 128 | 310 | < 300 | 0.00% |
| PASS | `blog_list` | 1,594 | 19 | 118 | 255 | < 300 | 0.00% |
| PASS | `blog_latest` | 1,585 | 12 | 109 | 239 | < 200 | 0.00% |
| PASS | `company_detail` | 2,052 | 7 | 104 | 229 | < 200 | 0.00% |
| PASS | `notifications` | 869 | 8 | 103 | 340 | < 300 | 0.00% |
| PASS | `job_detail` | 4,965 | 8 | 99 | 234 | < 200 | 0.00% |
| PASS | `jobs_filter` | 1,982 | 19 | 97 | 220 | < 300 | 0.00% |
| PASS | `unread_count` | 869 | 5 | 88 | 259 | < 150 | 0.00% |
| PASS | `jobs_search` | 4,097 | 6 | 76 | 172 | < 300 | 0.00% |
| PASS | `jobs_list` | 4,097 | 6 | 74 | 188 | < 300 | 0.00% |
| PASS | `blog_categories` | 1,585 | 5 | 66 | 170 | < 150 | 0.00% |

## 4. Test Summary

- **Total requests:** 33,721
- **Peak concurrent users:** 250 VUs
- **Throughput:** 68.8 requests/second
- **Unexpected error rate:** 0.000%
- **Endpoint status:** All 22 endpoints passed their P95 latency targets.

## 5. Conclusion

The stress test demonstrates that the application can handle a peak load of 250 virtual users while maintaining an overall P95 latency of 123 ms and a P99 latency of 276 ms.

All 22 tested endpoints passed their defined P95 latency thresholds, with no unexpected HTTP 4xx/5xx errors.

Although response times increased compared to the 60-VU baseline, the application maintained stable request processing without recording unexpected errors.

These results establish the stress test baseline for evaluating application behavior under higher concurrent workloads and identifying potential performance bottlenecks.