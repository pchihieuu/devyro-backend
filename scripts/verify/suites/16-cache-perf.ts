import * as bcryptjs from "bcryptjs";
import type { SuiteFn } from "../types";
import {
  CacheService,
  cache,
  stableStringify,
} from "../../../src/services/cache.service";
import { jobService } from "../../../src/services/job.service";
import { PasswordUtils } from "../../../src/utils/password.utils";
import { UserRole } from "../../../src/entities/User.entity";
import { ApplicationStatus } from "../../../src/entities/Application.entity";
import { SavedJob } from "../../../src/entities/SavedJob.entity";
import { requestStore } from "../../../src/observability/request-context";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const countQueries = async (fn: () => Promise<unknown>): Promise<number> => {
  const store = {
    requestId: "cp",
    traceId: undefined,
    queryCount: 0,
    fingerprints: new Map<string, number>(),
  };
  await requestStore.run(store, fn);
  return store.queryCount;
};

/** Redis giả trong bộ nhớ, ghi lại mọi lệnh để kiểm tra hành vi. */
const fakeRedis = (
  over: Partial<
    Record<"get" | "set" | "incr", (...a: any[]) => Promise<any>>
  > = {}
) => {
  const data = new Map<string, string>();
  const calls = { get: 0, set: 0, incr: 0, ttls: [] as number[] };
  const redis = {
    get: async (k: string) => {
      calls.get++;
      return data.get(k) ?? null;
    },
    set: async (k: string, v: string, _ex: string, ttl: number) => {
      calls.set++;
      calls.ttls.push(ttl);
      data.set(k, v);
      return "OK";
    },
    incr: async (k: string) => {
      calls.incr++;
      const n = Number(data.get(k) ?? 0) + 1;
      data.set(k, String(n));
      return n;
    },
    ...over,
  };
  return { redis: redis as any, calls, data };
};

export const run: SuiteFn = async (t, { ds, fx, runId }) => {
  // ───────────── stableStringify ─────────────
  t.eq(
    stableStringify({ b: 1, a: { d: 2, c: 3 } }),
    stableStringify({ a: { c: 3, d: 2 }, b: 1 }),
    "stableStringify: khác thứ tự khoá vẫn cùng chuỗi"
  );

  // ───────────── CacheService với Redis thật ─────────────
  const ns = `t${runId}`;
  let loads = 0;
  const loader = async () => {
    loads++;
    return { n: loads, when: new Date(0).toISOString() };
  };
  const first = await cache.getOrSet(ns, { q: 1 }, 30, loader);
  await sleep(80); // việc ghi cache là fire-and-forget
  const second = await cache.getOrSet(ns, { q: 1 }, 30, loader);
  t.ok(
    loads === 1 && JSON.stringify(first) === JSON.stringify(second),
    "cache: lần 2 là HIT, loader chỉ chạy 1 lần",
    { loads }
  );
  await cache.getOrSet(ns, { q: 2 }, 30, loader);
  t.eq(loads, 2, "cache: keyParts khác → entry khác");
  await sleep(80);
  await cache.getOrSet(ns, { q: 1 }, 30, loader);
  t.eq(loads, 2, "cache: entry cũ vẫn còn sau khi thêm entry khác");

  await cache.invalidate(ns);
  await cache.getOrSet(ns, { q: 1 }, 30, loader);
  t.eq(
    loads,
    3,
    "cache: invalidate(namespace) làm mọi key của namespace mất hiệu lực"
  );

  // Single-flight: nhiều request đồng thời cùng miss → loader chạy 1 lần
  let slowLoads = 0;
  const slow = async () => {
    slowLoads++;
    await sleep(60);
    return slowLoads;
  };
  const burst = await Promise.all(
    Array.from({ length: 12 }, () =>
      cache.getOrSet(ns, { q: "burst" }, 30, slow)
    )
  );
  t.ok(
    slowLoads === 1 && new Set(burst).size === 1,
    "cache: 12 request đồng thời miss → loader chạy đúng 1 lần (single-flight)",
    { slowLoads }
  );

  // Lỗi loader không được cache, propagate và lần sau thử lại
  let attempts = 0;
  const flaky = async () => {
    attempts++;
    if (attempts === 1) throw new Error("boom");
    return "ok";
  };
  await t.rejects(
    () => cache.getOrSet(ns, { q: "err" }, 30, flaky),
    (e) => e.message === "boom",
    "cache: lỗi của loader được ném ra nguyên vẹn"
  );
  t.eq(
    await cache.getOrSet(ns, { q: "err" }, 30, flaky),
    "ok",
    "cache: lỗi KHÔNG bị cache — lần sau chạy lại loader"
  );

  // ───────────── CacheService với Redis giả ─────────────
  {
    const f = fakeRedis();
    const svc = new CacheService(f.redis, true);
    await svc.getOrSet("x", { a: 1 }, 100, async () => 1);
    await sleep(20);
    t.ok(
      f.calls.ttls.length === 1 &&
        f.calls.ttls[0] >= 90 &&
        f.calls.ttls[0] <= 110,
      "cache: TTL có jitter ±10% quanh 100s",
      f.calls.ttls
    );
    const before = f.calls.set;
    await svc.getOrSet("x", { a: 2 }, 100, async () => undefined);
    await sleep(20);
    t.eq(f.calls.set, before, "cache: giá trị undefined không được ghi");
  }
  {
    const f = fakeRedis({ get: async () => "{không phải json" });
    const svc = new CacheService(f.redis, true);
    t.eq(
      await svc.getOrSet("x", { a: 1 }, 10, async () => "fresh"),
      "fresh",
      "cache: dữ liệu hỏng trong Redis → coi như MISS, trả dữ liệu mới"
    );
  }
  {
    let getCalls = 0;
    const f = fakeRedis({
      get: async () => {
        getCalls++;
        throw new Error("redis down");
      },
    });
    const svc = new CacheService(f.redis, true);
    let n = 0;
    const l = async () => ++n;
    const results = [] as number[];
    for (let i = 0; i < 6; i++)
      results.push(await svc.getOrSet("x", { a: 1 }, 10, l));
    t.ok(
      results.join() === "1,2,3,4,5,6",
      "cache: Redis lỗi → API vẫn trả dữ liệu từ loader mỗi lần",
      results
    );
    // 3 lần lỗi đầu mở cầu dao: các lần sau KHÔNG chạm Redis nữa
    t.eq(
      getCalls,
      3,
      "cache: đúng 3 lần lỗi thì cầu dao mở — 3 request sau KHÔNG chạm Redis nữa"
    );
  }
  {
    const f = fakeRedis({ get: () => new Promise(() => undefined) }); // treo vĩnh viễn
    const svc = new CacheService(f.redis, true);
    const t0 = Date.now();
    const v = await svc.getOrSet("x", { a: 1 }, 10, async () => "from-db");
    const elapsed = Date.now() - t0;
    t.ok(
      v === "from-db" && elapsed < 1000,
      `cache: Redis treo → timeout rồi dùng loader (mất ${elapsed}ms, không treo request)`
    );
  }
  {
    const f = fakeRedis();
    const svc = new CacheService(f.redis, false);
    let n = 0;
    await svc.getOrSet("x", {}, 10, async () => ++n);
    await svc.getOrSet("x", {}, 10, async () => ++n);
    t.ok(
      n === 2 && f.calls.get === 0,
      "cache: CACHE_ENABLED=false → luôn gọi loader, không chạm Redis"
    );
  }

  // ───────────── JobService: cache số đếm + invalidate ─────────────
  const employer = await fx.user(UserRole.EMPLOYER);
  const company = await fx.company(employer);
  const seeker = await fx.user();
  const tag = `CP${runId}`;
  const mkJob = (i: number) => fx.job(company, { title: `${tag} job ${i}` });
  const jobs = [] as Awaited<ReturnType<typeof mkJob>>[];
  for (let i = 0; i < 5; i++) jobs.push(await mkJob(i));
  const page = {
    page: 1,
    limit: 10,
    sortBy: "createdAt",
    order: "DESC" as const,
  };

  const nCold = await countQueries(() =>
    jobService.getJobs({ keyword: tag }, page)
  );
  await sleep(80);
  const nWarm = await countQueries(() =>
    jobService.getJobs({ keyword: tag }, page)
  );
  t.ok(
    nCold === 2 && nWarm === 1,
    `job list: lần đầu 2 query (danh sách + COUNT), lần sau 1 query (COUNT đã cache) — ${nCold} → ${nWarm}`
  );
  t.eq(
    (await jobService.getJobs({ keyword: tag }, page)).total,
    5,
    "job list: total = 5"
  );

  const created = await jobService.createJob(employer.id, {
    title: `${tag} job new`,
    description: "d",
    requirement: "r",
    category: "IT",
    location: "l",
    type: "Full-time",
    skills: ["react"],
  } as never);
  const afterCreate: any = await jobService.getJobs({ keyword: tag }, page);
  t.eq(
    afterCreate.total,
    6,
    "job list: tạo job → số đếm cập nhật ngay (invalidate)"
  );

  await jobService.toggleJobStatus(created.id, employer.id);
  const afterClose: any = await jobService.getJobs({ keyword: tag }, page);
  t.eq(afterClose.total, 5, "job list: đóng job → số đếm giảm ngay");

  await jobService.deleteJob(jobs[0].id, employer.id);
  const afterDelete: any = await jobService.getJobs({ keyword: tag }, page);
  t.eq(afterDelete.total, 4, "job list: xoá job → số đếm giảm ngay");

  // ───────────── Danh sách khi đã đăng nhập: tra cứu giới hạn theo trang ─────────────
  const savedRepo = ds.getRepository(SavedJob);
  await savedRepo.save(
    savedRepo.create({ jobseekerId: seeker.id, jobId: jobs[1].id } as never)
  );
  await fx.application(
    jobs[2],
    seeker,
    ApplicationStatus.INTERVIEW,
    new Date()
  );
  const wanted = ApplicationStatus.INTERVIEW;
  const withUser: any = await jobService.getJobs(
    { keyword: tag, userId: seeker.id },
    page
  );
  const items = withUser.items as any[];
  const byId = new Map(items.map((j) => [j.id, j]));
  t.ok(
    byId.get(jobs[1].id)?.isSaved === true &&
      byId.get(jobs[2].id)?.applicationStatus === wanted &&
      byId.get(jobs[3].id)?.isSaved === false &&
      byId.get(jobs[3].id)?.applicationStatus === null,
    "job list (đăng nhập): isSaved/applicationStatus đúng cho các job của trang",
    items.map((j) => ({
      id: j.id.slice(0, 4),
      s: j.isSaved,
      a: j.applicationStatus,
    }))
  );
  const nAuth = await countQueries(() =>
    jobService.getJobs({ keyword: tag, userId: seeker.id }, page)
  );
  t.ok(
    nAuth <= 3,
    `job list (đăng nhập): ≤ 3 query (danh sách + 2 tra cứu theo trang; COUNT đã cache) — thực tế ${nAuth}`
  );
  // Nhiều lịch sử không làm tăng số query (trước đây tải toàn bộ đơn + job đã lưu của người dùng)
  for (let i = 0; i < 6; i++) {
    const j = await fx.job(company, { title: `${tag} other ${i}` });
    await fx.application(j, seeker, ApplicationStatus.APPLIED, new Date());
    await savedRepo.save(
      savedRepo.create({ jobseekerId: seeker.id, jobId: j.id } as never)
    );
  }
  const nAuth2 = await countQueries(() =>
    jobService.getJobs({ keyword: tag, userId: seeker.id }, page)
  );
  t.ok(
    nAuth2 <= 3,
    `job list (đăng nhập): lịch sử tăng thêm 12 bản ghi vẫn ≤ 3 query — thực tế ${nAuth2}`
  );

  // ───────────── Chế độ rút gọn ─────────────
  const full: any = await jobService.getJobs({ keyword: tag }, page);
  const lite: any = await jobService.getJobs({ keyword: tag }, page, {
    summary: true,
  });
  const fullItem = full.items[0];
  const liteItem = lite.items[0];
  t.ok(
    fullItem.description === "d" && fullItem.requirement === "r",
    "summary: mặc định vẫn trả description + requirement (hợp đồng cũ)"
  );
  t.ok(
    liteItem.description === undefined &&
      liteItem.requirement === undefined &&
      !!liteItem.title &&
      !!liteItem.createdAt &&
      !!liteItem.company?.name &&
      liteItem.isClosed === false,
    "summary=true: bỏ description/requirement, giữ phần còn lại (title, createdAt, company, isClosed…)",
    Object.keys(liteItem)
  );

  // ───────────── bcrypt native ↔ bcryptjs ─────────────
  const hNew = await PasswordUtils.hash("Secret@123");
  t.ok(
    await bcryptjs.compare("Secret@123", hNew),
    `bcrypt: hash từ PasswordUtils (native=${PasswordUtils.isNative}) bcryptjs verify được`
  );
  const hOld = await bcryptjs.hash("Secret@123", 10);
  t.ok(
    await PasswordUtils.compare("Secret@123", hOld),
    "bcrypt: hash cũ do bcryptjs tạo vẫn đăng nhập được (không cần migrate mật khẩu)"
  );
  t.ok(
    !(await PasswordUtils.compare("sai-mat-khau", hOld)),
    "bcrypt: mật khẩu sai bị từ chối"
  );
  t.ok(
    PasswordUtils.isHashed(hNew) && PasswordUtils.isHashed(hOld),
    "bcrypt: isHashed nhận cả $2a$ và $2b$"
  );
};
