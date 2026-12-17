# Stress Test Baseline Report

**Baseline Date:** 2026-12-04 04:04:07 UTC

## 1. Test Configuration

| Parameter | Value |
|---|---|
| Base URL | `http://localhost:5000` |
| Peak Virtual Users (VUs) | 800 |
| Think Time | 1 |
| Total Requests | 50,613 |
| Throughput | 103.3 req/s |

## 2. Overall Performance

| Metric | Result |
|---|---:|
| P50 Latency | 2,219 ms |
| P95 Latency | 6,355 ms |
| P99 Latency | 9,679 ms |
| Max Latency | 24,252 ms |
| Unexpected Error Rate (4xx/5xx) | 0.316% |

## 3. Load Generation Warnings

The load generator reported insufficient VUs during the test:

```text
time="2026-12-04T03:57:25Z" level=warning
msg="Insufficient VUs, reached 10 active VUs and cannot initialize more"
executor=constant-arrival-rate scenario=login
```

### Warning Analysis

- **Executor:** `constant-arrival-rate`
- **Scenario:** `login`
- **Available active VUs:** 10
- **Issue:** The executor could not initialize additional VUs to maintain the configured arrival rate.

This indicates that the login scenario reached its configured VU allocation limit. Consequently, the load generator may not have maintained the intended request arrival rate.

The reported peak of 800 VUs should therefore be interpreted as the configured test target, not proof that all scenarios achieved their intended concurrency.

## 4. Endpoint Performance

All latency values are measured in milliseconds (ms).

| Status | Endpoint | Requests | P50 | P95 | P99 | Target (P95) | Error Rate |
|:---:|---|---:|---:|---:|---:|---:|---:|
| FAIL | `apply` | 156 | 10,394 | 14,997 | 20,933 | < 600 | 0.64% |
| FAIL | `blog_detail` | 2,392 | 8,168 | 10,452 | 17,088 | < 200 | 0.96% |
| FAIL | `employer_jobs` | 836 | 4,357 | 8,713 | 10,543 | < 300 | 0.84% |
| FAIL | `save_job` | 313 | 6,293 | 8,609 | 14,025 | < 400 | 0.64% |
| FAIL | `employer_analytics` | 836 | 4,240 | 7,457 | 9,521 | < 400 | 0.12% |
| FAIL | `jobs_list_auth` | 1,204 | 4,096 | 6,981 | 9,870 | < 300 | 0.33% |
| FAIL | `job_applicants` | 824 | 4,212 | 6,530 | 9,833 | < 400 | 0.24% |
| FAIL | `saved_jobs` | 1,223 | 4,153 | 6,524 | 9,693 | < 300 | 0.41% |
| FAIL | `company_jobs` | 3,088 | 4,111 | 6,418 | 9,916 | < 300 | 0.36% |
| FAIL | `my_applications` | 1,232 | 4,199 | 6,263 | 9,761 | < 300 | 0.81% |
| FAIL | `notifications` | 1,217 | 4,120 | 5,728 | 9,479 | < 300 | 0.25% |
| FAIL | `login` | 1,183 | 2,342 | 5,405 | 6,004 | < 800 | 0.51% |
| FAIL | `me` | 1,232 | 2,261 | 5,157 | 7,746 | < 200 | 0.49% |
| FAIL | `job_detail` | 7,462 | 2,153 | 4,790 | 6,552 | < 200 | 0.16% |
| FAIL | `blog_latest` | 2,423 | 2,082 | 3,767 | 5,094 | < 200 | 0.25% |
| FAIL | `company_detail` | 3,123 | 2,083 | 3,722 | 4,867 | < 200 | 0.06% |
| FAIL | `jobs_filter` | 3,173 | 2,083 | 3,710 | 5,002 | < 300 | 0.25% |
| FAIL | `blog_list` | 2,443 | 2,137 | 3,649 | 5,100 | < 300 | 0.29% |
| FAIL | `unread_count` | 1,232 | 2,138 | 3,607 | 5,401 | < 150 | 0.08% |
| FAIL | `blog_categories` | 2,422 | 2,033 | 3,516 | 4,843 | < 150 | 0.25% |
| FAIL | `jobs_list` | 6,295 | 2,067 | 3,475 | 5,023 | < 300 | 0.37% |
| FAIL | `jobs_search` | 6,295 | 2,065 | 3,468 | 5,082 | < 300 | 0.22% |

## 5. Test Summary

- **Total requests:** 50,613
- **Configured peak virtual users:** 800 VUs
- **Throughput:** 103.3 requests/second
- **Unexpected error rate:** 0.316%
- **Total tested endpoints:** 22
- **Passed endpoints:** 0 (0%)
- **Failed endpoints:** 22 (100%)
- **Load generator warning:** Insufficient VUs in the `login` scenario.

### Threshold Violations

The following metric categories exceeded their configured thresholds:

- `checks`
- Global `http_req_duration`
- All 22 endpoint-specific `http_req_duration` thresholds
- `http_req_failed`

## 6. Performance Analysis

### 6.1. Critical Bottlenecks

The most significant latency bottlenecks were:

| Endpoint | P95 Latency | Target | Exceedance |
|---|---:|---:|---:|
| `apply` | 14,997 ms | 600 ms | 25.00x |
| `blog_detail` | 10,452 ms | 200 ms | 52.26x |
| `employer_jobs` | 8,713 ms | 300 ms | 29.04x |
| `save_job` | 8,609 ms | 400 ms | 21.52x |
| `employer_analytics` | 7,457 ms | 400 ms | 18.64x |
| `jobs_list_auth` | 6,981 ms | 300 ms | 23.27x |
| `job_applicants` | 6,530 ms | 400 ms | 16.33x |
| `saved_jobs` | 6,524 ms | 300 ms | 21.75x |

### 6.2. Key Observations

- **Severe latency degradation:** Overall P95 reached 6,355 ms, while P99 reached 9,679 ms.
- **Application processing:** `apply` recorded the highest P95 latency at 14,997 ms.
- **Blog content retrieval:** `blog_detail` reached 10,452 ms at P95, suggesting potential bottlenecks in content retrieval or database operations.
- **Employer operations:** `employer_jobs` and `employer_analytics` experienced substantial response delays.
- **Error rate increase:** Unexpected HTTP errors reached 0.316%, indicating that the application started experiencing request failures under this workload.
- **Load generator limitation:** The insufficient VUs warning for `login` means the intended arrival rate may not have been sustained.

## 7. Conclusion

The stress test failed to meet the defined performance requirements under the configured 800-VU workload.

All 22 tested endpoints exceeded their respective P95 latency targets, while the overall P95 latency reached 6,355 ms. The unexpected error rate also increased to 0.316%.

The application exhibited substantial performance degradation, particularly in job application processing, blog detail retrieval, employer operations, and user-specific endpoints.

Additionally, the load generator reported insufficient VUs in the login scenario, introducing a limitation to the validity of the intended load profile.

Further investigation is required before determining the application's actual capacity under an 800-VU workload.

### Recommended Actions

1. **Review k6 configuration:** Investigate `preAllocatedVUs`, `maxVUs`, and the configured arrival rate for the login scenario.
2. **Database profiling:** Inspect PostgreSQL slow queries, query execution plans, indexing, and connection pool utilization.
3. **Connection pool optimization:** Review database connection limits, pool exhaustion, and waiting time under concurrent requests.
4. **Redis caching:** Evaluate caching for frequently accessed job listings, blog content, company details, and user-specific data.
5. **Application profiling:** Identify blocking I/O, CPU-intensive operations, and inefficient request processing.
6. **Repeat load testing:** Gradually increase the workload and verify that the load generator can sustain the intended arrival rate before evaluating application capacity.

This report serves as a high-load stress test reference for subsequent performance optimization and capacity evaluation.