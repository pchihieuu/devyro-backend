import type { SuiteFn } from "../types";
import { applicationRepository } from "../../../src/repositories/application.repository";
import { savedJobRepository } from "../../../src/repositories/savedJob.repository";
import { jobRepository } from "../../../src/repositories/job.repository";
import { UserRole } from "../../../src/entities/User.entity";
import { ApplicationStatus } from "../../../src/entities/Application.entity";
import { SavedJob } from "../../../src/entities/SavedJob.entity";
import { requestStore } from "../../../src/observability/request-context";

const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);

/** Đếm số query DB thực sự chạy trong `fn` (cùng cơ chế với suite analytics). */
const countQueries = async (fn: () => Promise<unknown>): Promise<number> => {
  const store = {
    requestId: "pg",
    traceId: undefined,
    queryCount: 0,
    fingerprints: new Map<string, number>(),
  };
  await requestStore.run(store, fn);
  return store.queryCount;
};

export const run: SuiteFn = async (t, { ds, fx, runId }) => {
  const employer = await fx.user(UserRole.EMPLOYER);
  const company = await fx.company(employer);
  const seeker = await fx.user();
  const other = await fx.user();

  // ───────────── applications của ứng viên (phân trang 2 bước) ─────────────
  const jobs = [];
  for (let i = 0; i < 8; i++)
    jobs.push(await fx.job(company, { title: `PG ${runId} ${i}` }));
  const apps = [
    await fx.application(jobs[0], seeker, ApplicationStatus.APPLIED, ago(1)),
    await fx.application(jobs[1], seeker, ApplicationStatus.ACCEPTED, ago(2)),
    await fx.application(jobs[2], seeker, ApplicationStatus.REJECTED, ago(3)),
    await fx.application(jobs[3], seeker, ApplicationStatus.APPLIED, ago(4)),
    await fx.application(jobs[4], seeker, ApplicationStatus.ACCEPTED, ago(5)),
    await fx.application(jobs[5], seeker, ApplicationStatus.WITHDRAWN, ago(6)), // bị ẩn mặc định
    await fx.application(jobs[6], seeker, ApplicationStatus.APPLIED, ago(7)),
  ];
  await fx.application(jobs[7], other, ApplicationStatus.APPLIED, ago(1)); // của người khác

  const q = (over: Record<string, unknown> = {}) =>
    ({
      page: 1,
      limit: 3,
      sortBy: "createdAt",
      order: "DESC",
      ...over,
    } as never);
  const expectDesc = [apps[0], apps[1], apps[2], apps[3], apps[4], apps[6]].map(
    (a) => a.id
  );

  const [p1, total] = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q()
  );
  t.eq(
    total,
    6,
    "applications: total = 6 (ẩn Withdrawn, không lẫn đơn của người khác)"
  );
  t.eq(
    p1.map((a) => a.id),
    expectDesc.slice(0, 3),
    "applications: trang 1 = 3 đơn mới nhất, đúng thứ tự"
  );
  const [p2] = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q({ page: 2 })
  );
  t.eq(
    p2.map((a) => a.id),
    expectDesc.slice(3, 6),
    "applications: trang 2 nối tiếp, không trùng/sót"
  );
  const [p3, total3] = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q({ page: 3 })
  );
  t.ok(
    p3.length === 0 && total3 === 6,
    "applications: trang vượt quá → rỗng nhưng total vẫn đúng"
  );

  const [asc] = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q({ order: "ASC", limit: 10 })
  );
  t.eq(
    asc.map((a) => a.id),
    [...expectDesc].reverse(),
    "applications: order ASC đảo đúng thứ tự"
  );

  const [acc, accTotal] = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q({ status: ApplicationStatus.ACCEPTED, limit: 10 })
  );
  t.ok(
    accTotal === 2 &&
      acc.length === 2 &&
      acc.every((a) => a.status === ApplicationStatus.ACCEPTED),
    "applications: lọc status=Accepted → 2 đơn, total khớp"
  );
  const wd = await applicationRepository.findAndCountByApplicant(
    seeker.id,
    q({ status: ApplicationStatus.WITHDRAWN, limit: 10 })
  );
  t.eq(wd[1], 1, "applications: status=Withdrawn xem được khi chọn tường minh");

  const first: any = p1[0];
  t.ok(
    first.job?.id === jobs[0].id &&
      first.job?.title &&
      first.job?.company?.name,
    "applications: quan hệ job + job.company vẫn được nạp đầy đủ",
    first.job
  );

  // Trùng createdAt: tie-breaker theo id → phân trang không trùng/sót
  const same = ago(0.5);
  const seeker2 = await fx.user();
  const tied = [];
  for (let i = 0; i < 4; i++)
    tied.push(
      await fx.application(jobs[i], seeker2, ApplicationStatus.APPLIED, same)
    );
  const seen: string[] = [];
  for (let page = 1; page <= 4; page++) {
    const [rows] = await applicationRepository.findAndCountByApplicant(
      seeker2.id,
      q({ page, limit: 1 })
    );
    seen.push(...rows.map((r) => r.id));
  }
  t.ok(
    new Set(seen).size === 4 && tied.every((a) => seen.includes(a.id)),
    "applications: 4 đơn cùng createdAt phân trang limit=1 → đủ 4, không trùng",
    seen
  );

  const nApp = await countQueries(() =>
    applicationRepository.findAndCountByApplicant(seeker.id, q())
  );
  t.ok(
    nApp <= 3,
    `applications: ≤ 3 query/trang (id, count song song, quan hệ) — thực tế ${nApp}`
  );

  // ───────────── saved jobs ─────────────
  const saved = ds.getRepository(SavedJob);
  const mk = async (
    user: typeof seeker,
    job: (typeof jobs)[number],
    d: number
  ) =>
    saved.save(
      saved.create({
        jobseekerId: user.id,
        jobId: job.id,
        createdAt: ago(d),
      } as never)
    );
  const s = [];
  for (let i = 0; i < 5; i++) s.push(await mk(seeker, jobs[i], i + 1));
  await mk(other, jobs[0], 1);

  const sp = { page: 1, limit: 2, sortBy: "createdAt", order: "DESC" } as never;
  const [sp1, sTotal] = await savedJobRepository.findAndCountByJobseeker(
    seeker.id,
    sp
  );
  t.eq(sTotal, 5, "saved: total = 5 (không lẫn của người khác)");
  t.eq(
    sp1.map((x) => x.id),
    [s[0].id, s[1].id],
    "saved: trang 1 mới nhất trước"
  );
  const [sp3] = await savedJobRepository.findAndCountByJobseeker(seeker.id, {
    ...(sp as object),
    page: 3,
  } as never);
  t.eq(
    sp3.map((x) => x.id),
    [s[4].id],
    "saved: trang cuối chỉ còn 1 phần tử"
  );
  t.ok(!!(sp1[0] as any).job?.company, "saved: quan hệ job.company được nạp");
  const [byTitle, tTotal] = await savedJobRepository.findAndCountByJobseeker(
    seeker.id,
    {
      page: 1,
      limit: 10,
      sortBy: "title",
      order: "ASC",
    } as never
  );
  t.ok(
    tTotal === 5 &&
      byTitle.map((x: any) => x.job.title).join() ===
        byTitle
          .map((x: any) => x.job.title)
          .sort()
          .join(),
    "saved: sortBy=title (đường cũ có join) vẫn đúng thứ tự và total"
  );

  // ───────────── tìm kiếm job (offset/limit + COUNT(*) tách riêng) ─────────────
  const tag = `SRCH${runId}`;
  const shared = ago(2); // 2 job trùng createdAt để thử tie-breaker
  const sj = [
    await fx.job(company, { title: `${tag} a`, createdAt: ago(1) }),
    await fx.job(company, { title: `${tag} b`, createdAt: shared }),
    await fx.job(company, { title: `${tag} c`, createdAt: shared }),
    await fx.job(company, { title: `${tag} d`, createdAt: ago(3) }),
    await fx.job(company, { title: `${tag} e`, createdAt: ago(4) }),
    await fx.job(company, { title: `${tag} f`, createdAt: ago(5) }),
    await fx.job(company, { title: `${tag} g`, createdAt: ago(6) }),
    await fx.job(company, {
      title: `${tag} closed`,
      isClosed: true,
      createdAt: ago(1),
    }),
  ];
  const open = sj.filter((j) => !j.isClosed);
  const sOpts = (page: number) => ({
    page,
    limit: 3,
    sortBy: "createdAt",
    order: "DESC" as const,
  });

  const all: string[] = [];
  let reportedTotal = -1;
  for (let page = 1; page <= 3; page++) {
    const [rows, count] = await jobRepository.search(
      { keyword: tag },
      sOpts(page)
    );
    all.push(...rows.map((r) => r.id));
    reportedTotal = count;
  }
  t.eq(reportedTotal, 7, "job search: total = 7 (loại job đã đóng)");
  t.ok(
    all.length === 7 &&
      new Set(all).size === 7 &&
      open.every((j) => all.includes(j.id)),
    "job search: 3 trang × 3 → đủ 7 job, không trùng/sót kể cả khi trùng createdAt",
    all
  );
  const [firstPage] = await jobRepository.search({ keyword: tag }, sOpts(1));
  t.eq(firstPage[0].id, sj[0].id, "job search: job mới nhất đứng đầu");
  t.ok(
    !!(firstPage[0] as any).company?.name,
    "job search: company vẫn được join (id/name/logo…)"
  );
  t.ok(
    (firstPage[0] as any).company?.employer === undefined,
    "job search: không còn join employer thừa"
  );
  const [, none] = await jobRepository.search(
    { keyword: `${tag}-không-có` },
    sOpts(1)
  );
  t.eq(none, 0, "job search: không khớp → total = 0");
  const nSearch = await countQueries(() =>
    jobRepository.search({ keyword: tag }, sOpts(1))
  );
  t.ok(
    nSearch <= 2,
    `job search: ≤ 2 query (danh sách + COUNT song song) — thực tế ${nSearch}`
  );
};
