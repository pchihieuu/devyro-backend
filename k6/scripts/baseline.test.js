// Baseline hiệu năng API — mô phỏng người dùng thật (think time, token dùng lại, mỗi VU một IP).
//
//   k6 run -e BASE_URL=http://localhost:5000 k6/scripts/baseline.test.js
//   k6 run -e PROFILE=smoke  ...      # 1 phút, kiểm tra kịch bản chạy đúng
//   k6 run -e PROFILE=baseline ...    # mặc định: warm-up → 2 mức tải → hạ tải (~7 phút)
//   k6 run -e PROFILE=stress -e PEAK=200 ...  # tìm điểm gãy
//
// Biến: BASE_URL, PEAK (VU đỉnh, mặc định 40), SEEKERS/EMPLOYERS (số tài khoản đã seed),
//       THINK (hệ số think time, 1 = bình thường), PASSWORD.
// Yêu cầu: dữ liệu từ `npm run seed:load`. API chạy với TRUST_PROXY=1 để mỗi VU có IP riêng
// (header X-Forwarded-For) — giống người dùng thật và không bị rate limit theo IP gom chung.
// Kết quả ghi ra k6/results/<profile>-<thời gian>.{json,md}.

import http from "k6/http";
import { check, sleep, group, fail } from "k6";
import exec from "k6/execution";

const BASE = __ENV.BASE_URL || "http://localhost:5000";
const API = `${BASE}/api/v1`;
const PROFILE = __ENV.PROFILE || "baseline";
const PEAK = Number(__ENV.PEAK || 40);
const SEEKERS = Number(__ENV.SEEKERS || 18500);
const EMPLOYERS = Number(__ENV.EMPLOYERS || 1500);
const PASSWORD = __ENV.PASSWORD || "LoadTest@123";
const THINK = Number(__ENV.THINK || 1);
// SUMMARY=1: danh sách job gọi với ?summary=true (không kèm description/requirement) để so sánh payload nhẹ.
const SUMMARY = __ENV.SUMMARY === "1" ? "&summary=true" : "";

// 409 (đã ứng tuyển) là kết quả hợp lệ; 429/5xx/4xx khác là lỗi.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 409));

// ── Mục tiêu p95 (ms) cho từng endpoint — đề xuất ban đầu, chỉnh theo SLO thực tế ──
export const TARGETS = {
  // đọc công khai
  jobs_list: 300,
  jobs_search: 300,
  jobs_filter: 300,
  jobs_list_auth: 300,
  job_detail: 200,
  company_detail: 200,
  company_jobs: 300,
  blog_list: 300,
  blog_latest: 200,
  blog_detail: 200,
  blog_categories: 150,
  // đọc có xác thực
  me: 200,
  my_applications: 300,
  saved_jobs: 300,
  notifications: 300,
  unread_count: 150,
  employer_jobs: 300,
  employer_analytics: 400,
  job_applicants: 400,
  // ghi
  apply: 600,
  save_job: 400,
  // bcrypt tốn CPU nên cho phép cao hơn
  login: 800,
};

const thresholds = {
  http_req_failed: ["rate<0.001"], // < 0.1% lỗi
  checks: ["rate>0.999"],
  http_req_duration: ["p(95)<400", "p(99)<1000"],
};
for (const [name, p95] of Object.entries(TARGETS)) {
  thresholds[`http_req_duration{endpoint:${name}}`] = [`p(95)<${p95}`];
  // Khai báo để k6 tạo sub-metric (cần cho bảng báo cáo theo endpoint)
  thresholds[`http_reqs{endpoint:${name}}`] = ["count>=0"];
  thresholds[`http_req_failed{endpoint:${name}}`] = ["rate<1"];
}

const peak = (share) => Math.max(1, Math.round(PEAK * share));
const ramp = (share) => {
  if (PROFILE === "smoke")
    return [
      { duration: "20s", target: peak(share) },
      { duration: "30s", target: peak(share) },
      { duration: "10s", target: 0 },
    ];
  if (PROFILE === "stress")
    return [
      { duration: "1m", target: peak(share * 0.25) },
      { duration: "2m", target: peak(share * 0.5) },
      { duration: "2m", target: peak(share) },
      { duration: "2m", target: peak(share) },
      { duration: "1m", target: 0 },
    ];
  // baseline
  return [
    { duration: "45s", target: peak(share * 0.5) }, // warm-up (nạp cache, JIT, pool)
    { duration: "2m", target: peak(share * 0.5) }, // mức vừa
    { duration: "30s", target: peak(share) },
    { duration: "3m", target: peak(share) }, // mức đỉnh
    { duration: "30s", target: 0 },
  ];
};

export const options = {
  scenarios: {
    browse: {
      executor: "ramping-vus",
      exec: "browse",
      startVUs: 0,
      stages: ramp(0.7),
      gracefulRampDown: "10s",
    },
    seeker: {
      executor: "ramping-vus",
      exec: "seeker",
      startVUs: 0,
      stages: ramp(0.22),
      gracefulRampDown: "10s",
    },
    employer: {
      executor: "ramping-vus",
      exec: "employer",
      startVUs: 0,
      stages: ramp(0.08),
      gracefulRampDown: "10s",
    },
    // Login "mới" ở tốc độ thấp để đo riêng chi phí bcrypt
    login: {
      executor: "constant-arrival-rate",
      exec: "loginOnly",
      rate: PROFILE === "stress" ? 2 : 1,
      timeUnit: "1s",
      duration:
        PROFILE === "smoke" ? "60s" : PROFILE === "stress" ? "8m" : "7m",
      preAllocatedVUs: 3,
      maxVUs: 10,
    },
  },
  thresholds,
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

// ── helpers ──
const think = (min, max) => sleep((min + Math.random() * (max - min)) * THINK);
const rnd = (n) => 1 + Math.floor(Math.random() * n);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const vuIp = () => `10.${(__VU >> 8) & 255}.${__VU & 255}.1`;

function params(endpoint, token, extra = {}) {
  const headers = Object.assign(
    { "Content-Type": "application/json", "X-Forwarded-For": vuIp() },
    extra
  );
  if (token) headers.Authorization = `Bearer ${token}`;
  return { headers, tags: { endpoint } };
}

function get(endpoint, path, token) {
  const res = http.get(`${API}${path}`, params(endpoint, token));
  check(res, { [`${endpoint} 2xx`]: (r) => r.status >= 200 && r.status < 300 });
  return res;
}

const body = (res) => {
  try {
    return JSON.parse(res.body);
  } catch (e) {
    return {};
  }
};

// Token dùng lại theo VU, đăng nhập lại khi sắp hết hạn (access token mặc định 15 phút).
const session = { token: null, at: 0, who: null };
function ensureLogin(role) {
  const now = Date.now();
  if (
    session.token &&
    session.who === role &&
    now - session.at < 10 * 60 * 1000
  )
    return session.token;
  const n = role === "employer" ? rnd(EMPLOYERS) : rnd(SEEKERS);
  const email = `loadtest-${
    role === "employer" ? "employer" : "seeker"
  }-${n}@loadtest.dev`;
  const res = http.post(
    `${API}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    params("login")
  );
  const ok = check(res, { "login 200": (r) => r.status === 200 });
  if (!ok) return null;
  const j = body(res);
  session.token = j.accessToken || (j.data && j.data.accessToken) || null;
  session.at = now;
  session.who = role;
  return session.token;
}

// ── dữ liệu dùng chung, lấy một lần ──
export function setup() {
  const jobs = [];
  const companies = new Set();
  for (let page = 1; page <= 6; page++) {
    const res = http.get(`${API}/jobs?page=${page}&limit=50`, params("setup"));
    if (res.status !== 200)
      fail(`setup: GET /jobs trả ${res.status} — API chạy chưa? đã seed chưa?`);
    for (const j of body(res).data || []) {
      jobs.push(j.id);
      if (j.company && j.company.id) companies.add(j.company.id);
    }
  }
  if (jobs.length === 0)
    fail("setup: không có job nào — chạy `npm run seed:load` trước");
  // Chỉ lấy slug bài ĐÃ PUBLISH (bài draft/archived trả 404 là đúng, không phải lỗi)
  const slugs = [];
  for (let page = 1; page <= 3; page++) {
    const res = http.get(`${API}/blogs?page=${page}&limit=50`, params("setup"));
    for (const b of body(res).data || []) slugs.push(b.slug);
  }
  return { jobs, companies: Array.from(companies), slugs };
}

const KEYWORDS = [
  "developer",
  "react",
  "engineer",
  "python",
  "java",
  "backend",
  "designer",
  "devops",
];
const LOCATIONS = ["Ho Chi Minh City", "Ha Noi", "Da Nang", "Remote"];
const CATEGORIES = [
  "Software Development",
  "Data & AI",
  "DevOps & Cloud",
  "QA & Testing",
];
const TYPES = ["Full-time", "Remote", "Hybrid", "Contract"];
const LEVELS = ["Junior", "Middle", "Senior"];

// ── 1. Khách duyệt (70%): xem job, tìm kiếm, công ty, blog ──
export function browse(data) {
  group("browse", () => {
    get(
      "jobs_list",
      `/jobs?page=${rnd(20)}&limit=10&sortBy=createdAt&order=DESC${SUMMARY}`
    );
    think(1, 3);
    get(
      "jobs_search",
      `/jobs?page=1&limit=10&keyword=${pickOne(KEYWORDS)}${SUMMARY}`
    );
    think(1, 3);
    if (Math.random() < 0.5) {
      get(
        "jobs_filter",
        `/jobs?page=1&limit=10&category=${encodeURIComponent(
          pickOne(CATEGORIES)
        )}&type=${encodeURIComponent(pickOne(TYPES))}&level=${pickOne(
          LEVELS
        )}&location=${encodeURIComponent(pickOne(LOCATIONS))}${SUMMARY}`
      );
      think(1, 2);
    }
    get("job_detail", `/jobs/${pickOne(data.jobs)}`);
    think(2, 6);
    if (Math.random() < 0.5) {
      const cid = pickOne(data.companies);
      get("company_detail", `/companies/${cid}`);
      think(1, 2);
      get("company_jobs", `/companies/${cid}/jobs?page=1&limit=10`);
      think(1, 3);
    }
    if (Math.random() < 0.4) {
      get("blog_list", `/blogs?page=${rnd(30)}&limit=10`);
      think(1, 3);
      get("blog_latest", `/blogs/latest?limit=5`);
      get("blog_categories", `/blogs/categories`);
      if (data.slugs.length)
        get("blog_detail", `/blogs/${pickOne(data.slugs)}`);
      think(2, 5);
    }
  });
}

// ── 2. Ứng viên (22%): hồ sơ, đơn, việc đã lưu, thông báo (polling), ứng tuyển ──
export function seeker(data) {
  const token = ensureLogin("jobseeker");
  if (!token) {
    sleep(5 * THINK);
    return;
  }
  group("seeker", () => {
    get("me", `/users/me`, token);
    get("unread_count", `/notifications/unread-count`, token);
    think(1, 2);
    get("my_applications", `/applications/my?page=1&limit=10`, token);
    think(1, 3);
    get("saved_jobs", `/saved-jobs/my?page=1&limit=10`, token);
    get("notifications", `/notifications?page=1&limit=20`, token);
    think(2, 5);
    // Danh sách job KHI ĐÃ ĐĂNG NHẬP: kèm isSaved/applicationStatus cho từng job của trang
    get("jobs_list_auth", `/jobs?page=${rnd(10)}&limit=10${SUMMARY}`, token);
    think(2, 4);
    get("job_detail", `/jobs/${pickOne(data.jobs)}`, token);
    think(2, 4);
    if (Math.random() < 0.25) {
      const jobId = pickOne(data.jobs);
      const res = http.post(
        `${API}/saved-jobs/${jobId}`,
        null,
        params("save_job", token)
      );
      check(res, { "save_job ok": (r) => r.status < 400 });
      think(1, 2);
    }
    if (Math.random() < 0.15) {
      const jobId = pickOne(data.jobs);
      const idem = `${__VU}-${__ITER}-${Date.now()}`;
      const res = http.post(
        `${API}/applications/apply/${jobId}`,
        null,
        params("apply", token, { "Idempotency-Key": idem })
      );
      check(res, { "apply ok|dup": (r) => r.status < 400 || r.status === 409 });
    }
    think(3, 8);
  });
}

// ── 3. Nhà tuyển dụng (8%): job của mình, thống kê, danh sách ứng viên ──
export function employer(data) {
  const token = ensureLogin("employer");
  if (!token) {
    sleep(5 * THINK);
    return;
  }
  group("employer", () => {
    const list = get("employer_jobs", `/jobs/employer?page=1&limit=10`, token);
    think(1, 3);
    get("employer_analytics", `/analytics/overview`, token);
    think(2, 5);
    const mine = (body(list).data || []).map((j) => j.id);
    if (mine.length)
      get("job_applicants", `/applications/job/${pickOne(mine)}`, token);
    think(3, 8);
  });
}

// ── 4. Đăng nhập mới (đo riêng bcrypt) ──
export function loginOnly() {
  const i = exec.scenario.iterationInTest;
  const email = `loadtest-seeker-${1 + (i % SEEKERS)}@loadtest.dev`;
  // mỗi lần một IP khác để không dính limiter 5 lần/15 phút của /auth/login
  const ip = `10.250.${(i >> 8) & 255}.${i & 255}`;
  const res = http.post(
    `${API}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    {
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      tags: { endpoint: "login" },
    }
  );
  check(res, { "login 200": (r) => r.status === 200 });
}

// ── Báo cáo ──
const pad = (s, n) => String(s).padEnd(n);
const f = (v) => (v === undefined ? "-" : v.toFixed(0));

export function handleSummary(data) {
  const rows = [];
  for (const name of Object.keys(TARGETS)) {
    const d = data.metrics[`http_req_duration{endpoint:${name}}`];
    const fl = data.metrics[`http_req_failed{endpoint:${name}}`];
    const cnt = data.metrics[`http_reqs{endpoint:${name}}`];
    if (!d) continue;
    const v = d.values;
    rows.push({
      name,
      count: cnt ? cnt.values.count : 0,
      p50: v.med,
      p95: v["p(95)"],
      p99: v["p(99)"],
      max: v.max,
      target: TARGETS[name],
      fail: fl ? fl.values.rate * 100 : 0,
      ok: v["p(95)"] < TARGETS[name],
    });
  }
  rows.sort((a, b) => b.p95 - a.p95);

  const all = data.metrics.http_req_duration.values;
  const reqs = data.metrics.http_reqs.values;
  const failed = data.metrics.http_req_failed
    ? data.metrics.http_req_failed.values.rate * 100
    : 0;
  const head =
    `# Baseline ${PROFILE} — ${new Date().toISOString()}\n\n` +
    `- BASE_URL: ${BASE}  | PEAK VUs: ${PEAK}  | THINK: ${THINK}\n` +
    `- Tổng request: ${reqs.count}  (${reqs.rate.toFixed(1)} req/s)\n` +
    `- Latency toàn cục: p50 ${f(all.med)}ms · p95 ${f(
      all["p(95)"]
    )}ms · p99 ${f(all["p(99)"])}ms · max ${f(all.max)}ms\n` +
    `- Tỷ lệ lỗi (4xx/5xx không mong đợi): ${failed.toFixed(3)}%\n\n`;
  const table =
    "| Endpoint | Requests | p50 (ms) | p95 (ms) | p99 (ms) | Mục tiêu p95 | Lỗi % | Đạt |\n|---|---:|---:|---:|---:|---:|---:|:--:|\n" +
    rows
      .map(
        (r) =>
          `| ${r.name} | ${r.count} | ${f(r.p50)} | ${f(r.p95)} | ${f(
            r.p99
          )} | ${r.target} | ${r.fail.toFixed(2)} | ${r.ok ? "✅" : "❌"} |`
      )
      .join("\n") +
    "\n";

  const text = head + table;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const stdout =
    "\n" +
    head +
    rows
      .map(
        (r) =>
          `${r.ok ? "PASS" : "FAIL"} ${pad(r.name, 20)} n=${pad(
            r.count,
            6
          )} p50=${pad(f(r.p50), 5)} p95=${pad(f(r.p95), 5)} p99=${pad(
            f(r.p99),
            5
          )} target<${r.target}  err=${r.fail.toFixed(2)}%`
      )
      .join("\n") +
    "\n";
  return {
    stdout,
    [`k6/results/${PROFILE}-${stamp}.md`]: text,
    [`k6/results/${PROFILE}-${stamp}.json`]: JSON.stringify(data, null, 2),
  };
}
