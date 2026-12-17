# Stress Test Baseline Report

**Baseline Date:** 2026-12-03 05:58:58 UTC

## 1. Test Configuration

| Parameter | Value |
|---|---|
| Base URL | `http://localhost:5000` |
| Peak Virtual Users (VUs) | 250 |
| Think Time | 1 |
| Total Requests | 31,962 |
| Throughput | 65.2 req/s |

## 2. Overall Performance

| Metric | Result |
|---|---:|
| P50 Latency | 100 ms |
| P95 Latency | 563 ms |
| P99 Latency | 956 ms |
| Max Latency | 2,479 ms |
| Unexpected Error Rate (4xx/5xx) | 0.000% |

## 3. Endpoint Performance

All latency values are measured in milliseconds (ms).

| Status | Endpoint | Requests | P50 | P95 | P99 | Target (P95) | Error Rate |
|:---:|---|---:|---:|---:|---:|---:|---:|
| FAIL | `apply` | 144 | 251 | 2,003 | 2,358 | < 600 | 0.00% |
| FAIL | `save_job` | 216 | 182 | 1,147 | 1,452 | < 400 | 0.00% |
| FAIL | `blog_detail` | 1,532 | 99 | 1,122 | 1,671 | < 200 | 0.00% |
| FAIL | `job_applicants` | 487 | 153 | 935 | 1,138 | < 400 | 0.00% |
| FAIL | `employer_jobs` | 487 | 168 | 904 | 1,102 | < 300 | 0.00% |
| FAIL | `employer_analytics` | 487 | 151 | 839 | 1,173 | < 400 | 0.00% |
| FAIL | `my_applications` | 961 | 125 | 771 | 1,095 | < 300 | 0.00% |
| FAIL | `saved_jobs` | 961 | 114 | 756 | 1,018 | < 300 | 0.00% |
| FAIL | `notifications` | 961 | 65 | 709 | 950 | < 300 | 0.00% |
| FAIL | `company_jobs` | 1,907 | 104 | 684 | 950 | < 300 | 0.00% |
| FAIL | `me` | 961 | 136 | 590 | 745 | < 200 | 0.00% |
| FAIL | `job_detail` | 4,788 | 95 | 510 | 886 | < 200 | 0.00% |
| FAIL | `jobs_search` | 3,827 | 147 | 480 | 645 | < 300 | 0.00% |
| FAIL | `unread_count` | 961 | 61 | 479 | 622 | < 150 | 0.00% |
| FAIL | `blog_list` | 1,543 | 105 | 453 | 625 | < 300 | 0.00% |
| PASS | `login` | 1,036 | 101 | 450 | 638 | < 800 | 0.00% |
| FAIL | `jobs_filter` | 1,891 | 97 | 411 | 534 | < 300 | 0.00% |
| FAIL | `company_detail` | 1,910 | 81 | 407 | 502 | < 200 | 0.00% |
| FAIL | `blog_latest` | 1,533 | 82 | 386 | 510 | < 200 | 0.00% |
| FAIL | `jobs_list` | 3,827 | 81 | 383 | 518 | < 300 | 0.00% |
| FAIL | `blog_categories` | 1,533 | 40 | 332 | 467 | < 150 | 0.00% |

## 4. Test Summary

- **Total requests:** 31,962
- **Peak concurrent users:** 250 VUs
- **Throughput:** 65.2 requests/second
- **Unexpected error rate:** 0.000%
- **Total tested endpoints:** 21
- **Passed endpoints:** 1 (4.76%)
- **Failed endpoints:** 20 (95.24%)

### Threshold Violations

The following performance thresholds were exceeded:

- Global `http_req_duration` threshold.
- 20 endpoint-specific P95 latency thresholds.

Although no unexpected HTTP 4xx/5xx errors were recorded, the test failed because most endpoints exceeded their defined latency targets.

## 5. Performance Analysis

### 5.1. Critical Bottlenecks

The most significant latency bottlenecks were:

| Endpoint | P95 Latency | Target | Exceedance |
|---|---:|---:|---:|
| `apply` | 2,003 ms | 600 ms | 3.34x |
| `save_job` | 1,147 ms | 400 ms | 2.87x |
| `blog_detail` | 1,122 ms | 200 ms | 5.61x |
| `job_applicants` | 935 ms | 400 ms | 2.34x |
| `employer_jobs` | 904 ms | 300 ms | 3.01x |
| `employer_analytics` | 839 ms | 400 ms | 2.10x |
| `my_applications` | 771 ms | 300 ms | 2.57x |
| `saved_jobs` | 756 ms | 300 ms | 2.52x |

### 5.2. Key Observations

- **High response latency:** Overall P95 latency reached 563 ms, while P99 reached 956 ms.
- **Application endpoints:** `apply` and `save_job` experienced significant latency spikes under concurrent workloads.
- **Blog endpoints:** `blog_detail` recorded the highest P95 latency among all tested endpoints, indicating a potential bottleneck in content retrieval or database query execution.
- **Employer endpoints:** Analytics, job listings, and applicant retrieval experienced substantial latency degradation.
- **Error handling:** The application maintained a 0.000% unexpected error rate despite the high response latency.

## 6. Conclusion

The stress test failed to meet the defined performance requirements under a peak load of 250 virtual users.

Only 1 out of 21 tested endpoints passed its P95 latency target. The remaining 20 endpoints exceeded their respective thresholds.

Despite maintaining a 0.000% unexpected HTTP error rate, the application demonstrated significant performance degradation, particularly in job application processing, saved jobs, employer operations, and blog content retrieval.

Further investigation and optimization are required before considering the application stable under this workload.

Recommended areas for investigation:

1. **Database optimization:** Review slow queries, indexing strategies, connection pooling, and N+1 query patterns.
2. **Caching strategy:** Evaluate Redis caching for frequently accessed job listings, company information, blog content, and user-specific data.
3. **Database connection management:** Inspect PostgreSQL connection utilization and query contention under concurrent workloads.
4. **Application profiling:** Identify CPU-intensive operations, blocking I/O, and inefficient request processing.
5. **Performance regression testing:** Repeat the stress test after each optimization and compare results against this baseline.

This report serves as a reference for identifying performance improvements and tracking subsequent stress test results.