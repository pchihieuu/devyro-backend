# Performance Baseline Report

**Baseline Date:** 2026-12-03 11:48:53 UTC

## 1. Test Configuration

| Parameter | Value |
|---|---|
| Base URL | `http://localhost:5000` |
| Peak Virtual Users (VUs) | 60 |
| Think Time | 1 |
| Total Requests | 8,282 |
| Throughput | 19.7 req/s |

## 2. Overall Performance

| Metric | Result |
|---|---:|
| P50 Latency | 7 ms |
| P95 Latency | 58 ms |
| P99 Latency | 90 ms |
| Max Latency | 422 ms |
| Unexpected Error Rate (4xx/5xx) | 0.000% |

## 3. Endpoint Performance

All latency values are measured in milliseconds (ms).

| Status | Endpoint | Requests | P50 | P95 | P99 | Target (P95) | Error Rate |
|:---:|---|---:|---:|---:|---:|---:|---:|
| PASS | `apply` | 28 | 28 | 153 | 194 | < 600 | 0.00% |
| PASS | `login` | 439 | 66 | 128 | 223 | < 800 | 0.00% |
| PASS | `save_job` | 48 | 13 | 39 | 70 | < 400 | 0.00% |
| PASS | `jobs_filter` | 516 | 15 | 33 | 52 | < 300 | 0.00% |
| PASS | `employer_analytics` | 121 | 10 | 30 | 78 | < 400 | 0.00% |
| PASS | `blog_list` | 388 | 13 | 30 | 49 | < 300 | 0.00% |
| PASS | `my_applications` | 210 | 7 | 26 | 110 | < 300 | 0.00% |
| PASS | `employer_jobs` | 121 | 8 | 24 | 30 | < 300 | 0.00% |
| PASS | `blog_detail` | 385 | 9 | 24 | 35 | < 200 | 0.00% |
| PASS | `jobs_search` | 958 | 5 | 22 | 63 | < 300 | 0.00% |
| PASS | `job_applicants` | 121 | 8 | 21 | 98 | < 400 | 0.00% |
| PASS | `jobs_list_auth` | 210 | 7 | 21 | 42 | < 300 | 0.00% |
| PASS | `blog_latest` | 385 | 8 | 20 | 25 | < 200 | 0.00% |
| PASS | `saved_jobs` | 210 | 7 | 19 | 38 | < 300 | 0.00% |
| PASS | `company_jobs` | 496 | 7 | 18 | 30 | < 300 | 0.00% |
| PASS | `me` | 210 | 6 | 17 | 34 | < 200 | 0.00% |
| PASS | `job_detail` | 1,167 | 6 | 16 | 33 | < 200 | 0.00% |
| PASS | `notifications` | 210 | 4 | 14 | 30 | < 300 | 0.00% |
| PASS | `jobs_list` | 958 | 5 | 14 | 34 | < 300 | 0.00% |
| PASS | `company_detail` | 497 | 4 | 13 | 26 | < 200 | 0.00% |
| PASS | `unread_count` | 210 | 3 | 9 | 18 | < 150 | 0.00% |
| PASS | `blog_categories` | 385 | 2 | 8 | 13 | < 150 | 0.00% |

## 4. Test Summary

- **Total requests:** 8,282
- **Peak concurrent users:** 60 VUs
- **Throughput:** 19.7 requests/second
- **Unexpected error rate:** 0.000%
- **Endpoint status:** All 22 endpoints passed their P95 latency targets.

## 5. Conclusion

The baseline benchmark demonstrates that all tested endpoints meet their defined P95 latency targets under a peak load of 60 virtual users.

The overall P95 latency is 58 ms, with a P99 latency of 90 ms and no unexpected HTTP 4xx/5xx errors.

These results establish the initial performance baseline for future load testing and performance regression comparisons.