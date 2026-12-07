import { AppDataSource } from "../config/database.config";
import { Job } from "../entities/Job.entity";
import { IsNull, SelectQueryBuilder } from "typeorm";
import { PaginationOptions, getSkip } from "../utils/pagination.util";
import { containsPattern } from "../utils/like.util";

export interface JobFilters {
  keyword?: string;
  location?: string;
  category?: string | string[];
  type?: string | string[];
  level?: string;
  minSalary?: number;
  maxSalary?: number;
  skills?: string | string[];
}

const COMPANY_SUMMARY_SELECT = {
  id: true,
  name: true,
  logo: true,
  industry: true,
  size: true,
} as const;

const COMPANY_DETAIL_SELECT = {
  id: true,
  name: true,
  logo: true,
  size: true,
  industry: true,
  address: true,
  website: true,
  description: true,
  benefits: true,
  foundedYear: true,
} as const;

export class JobRepository {
  private repo = AppDataSource.getRepository(Job);

  // ---- write ops ----

  create(data: Partial<Job>): Job {
    return this.repo.create(data);
  }

  async save(job: Job): Promise<Job> {
    return this.repo.save(job);
  }

  async softDelete(jobId: string): Promise<void> {
    await this.repo.softDelete(jobId);
  }

  // ---- single-record reads ----

  async findById(jobId: string): Promise<Job | null> {
    return this.repo.findOne({ where: { id: jobId } });
  }

  /** Dùng cho check ownership (update/delete/toggle) - chỉ cần company.employerId */
  async findByIdWithCompany(jobId: string): Promise<Job | null> {
    return this.repo.findOne({ where: { id: jobId }, relations: ["company"] });
  }

  /** Job còn active (chưa soft-delete) kèm company + employer - dùng khi apply/xem applicants */
  async findActiveByIdWithCompany(jobId: string): Promise<Job | null> {
    return this.repo.findOne({
      where: { id: jobId, deletedAt: IsNull() },
      relations: ["company", "company.employer"],
    });
  }

  /** Dùng cho public detail page (getJobById) - company detail đầy đủ */
  async findByIdWithCompanyDetail(jobId: string): Promise<Job | null> {
    return this.repo.findOne({
      where: { id: jobId },
      relations: ["company", "company.employer"],
      select: { company: COMPANY_DETAIL_SELECT },
    });
  }

  // ---- list reads ----

  async findAndCountByCompany(
    companyId: string,
    { page, limit, sortBy, order }: PaginationOptions
  ): Promise<[Job[], number]> {
    return this.repo.findAndCount({
      where: { companyId },
      relations: ["company"],
      order: { [sortBy]: order },
      skip: getSkip(page, limit),
      take: limit,
    });
  }

  /** Chỉ job đang mở - dùng ở public company profile page */
  async findAndCountActiveByCompany(
    companyId: string,
    { page, limit, sortBy, order }: PaginationOptions
  ): Promise<[Job[], number]> {
    return this.repo.findAndCount({
      where: { companyId, isClosed: false },
      relations: ["company"],
      order: { [sortBy]: order },
      skip: getSkip(page, limit),
      take: limit,
    });
  }

  // ---- aggregates (dùng cho updateCompanyStats) ----

  async countByCompany(companyId: string): Promise<number> {
    return this.repo.count({ where: { companyId } });
  }

  async countActiveByCompany(companyId: string): Promise<number> {
    return this.repo.count({ where: { companyId, isClosed: false } });
  }

  private normalizeSkills(skills?: string | string[]): string[] {
    if (!skills) return [];
    return (Array.isArray(skills) ? skills : [skills])
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private normalizeList(value?: string | string[]): string[] | undefined {
    if (!value) return undefined;
    return Array.isArray(value) ? value : [value];
  }

  private applyFilters(qb: SelectQueryBuilder<Job>, filters: JobFilters) {
    qb.where("job.isClosed = :isClosed", { isClosed: false });

    if (filters.keyword) {
      qb.andWhere("job.title ILIKE :keyword", {
        keyword: containsPattern(filters.keyword),
      });
    }
    if (filters.location) {
      qb.andWhere("job.location ILIKE :location", {
        location: containsPattern(filters.location),
      });
    }

    const categories = this.normalizeList(filters.category);
    if (categories)
      qb.andWhere("job.category IN (:...categories)", { categories });

    const types = this.normalizeList(filters.type);
    if (types) qb.andWhere("job.type IN (:...types)", { types });

    if (filters.level)
      qb.andWhere("job.level = :level", { level: filters.level });

    if (filters.minSalary && filters.maxSalary) {
      qb.andWhere(
        "job.salaryMax >= :minSalary AND job.salaryMin <= :maxSalary",
        {
          minSalary: Number(filters.minSalary),
          maxSalary: Number(filters.maxSalary),
        }
      );
    } else if (filters.minSalary) {
      qb.andWhere("job.salaryMax >= :minSalary", {
        minSalary: Number(filters.minSalary),
      });
    } else if (filters.maxSalary) {
      qb.andWhere("job.salaryMin <= :maxSalary", {
        maxSalary: Number(filters.maxSalary),
      });
    }

    return qb;
  }

  private applySkillFilter(qb: SelectQueryBuilder<Job>, skillList: string[]) {
    // && = "overlap": job.skills có ít nhất 1 phần tử trùng với skillList
    // (giữ đúng semantics OR như logic ILIKE cũ, không phải match hết).
    // Skills luôn được lowercase ở validator khi ghi (và migration
    // LowercaseJobSkills chuẩn hoá dữ liệu cũ) nên so khớp trực tiếp được —
    // khác với `EXISTS (unnest ... LOWER(skill))` trước đây, `&&` dùng được
    // GIN index IDX_jobs_skills_gin thay vì quét từng dòng.
    qb.andWhere(`job.skills && :skills::text[]`, {
      skills: skillList.map((s) => s.toLocaleLowerCase()),
    });
    return qb;
  }

  /**
   * Cột dài chỉ cần ở trang chi tiết. Chế độ `summary` (opt-in, `?summary=true`) bỏ chúng khỏi
   * danh sách: đo thực tế, ghi socket + serialize chiếm ~37% CPU của Node khi tải cao, phần lớn
   * là body của danh sách job (mô tả + yêu cầu ≈ 2,3KB/job). Danh sách tạm thời không có hai
   * trường này; mặc định (không có tham số) vẫn trả đầy đủ để không phá hợp đồng cũ.
   */
  private static readonly LONG_TEXT_COLUMNS = new Set([
    "description",
    "requirement",
  ]);

  private summaryColumns(): string[] {
    return this.repo.metadata.columns
      .map((c) => c.propertyName)
      .filter((name) => !JobRepository.LONG_TEXT_COLUMNS.has(name))
      .map((name) => `job.${name}`);
  }

  /**
   * Trang dữ liệu cho tìm kiếm job (xem `search` về lý do dùng offset/limit + tie-breaker).
   */
  async searchItems(
    filters: JobFilters,
    { page, limit, sortBy, order }: PaginationOptions,
    options: { summary?: boolean } = {}
  ): Promise<Job[]> {
    const skillList = this.normalizeSkills(filters.skills);

    const listQb = this.repo
      .createQueryBuilder("job")
      // Chỉ join company (đủ cho card danh sách). Bản cũ còn join thêm
      // company.employer rồi .select() không lấy cột nào của nó → join users vô ích.
      .leftJoin("job.company", "company")
      .select([
        ...(options.summary ? this.summaryColumns() : ["job"]),
        "company.id",
        "company.name",
        "company.logo",
        "company.industry",
        "company.size",
      ]);
    this.applyFilters(listQb, filters);
    if (skillList.length > 0) this.applySkillFilter(listQb, skillList);
    return listQb
      .orderBy(`job.${sortBy}`, order)
      .addOrderBy("job.id", "ASC")
      .offset(getSkip(page, limit))
      .limit(limit)
      .getMany();
  }

  /** Tổng số job khớp bộ lọc: COUNT(*) trên `jobs`, không join, không COUNT(DISTINCT). */
  async countMatching(filters: JobFilters): Promise<number> {
    const skillList = this.normalizeSkills(filters.skills);
    const countQb = this.repo
      .createQueryBuilder("job")
      .select("COUNT(*)", "cnt");
    this.applyFilters(countQb, filters);
    if (skillList.length > 0) this.applySkillFilter(countQb, skillList);
    const row = await countQb.getRawOne<{ cnt: string }>();
    return Number(row?.cnt ?? 0);
  }

  /**
   * Danh sách + tổng số cho trang tìm kiếm job.
   *
   * Hai thay đổi so với bản dùng `skip/take` + `getManyAndCount()` (đo trên 60k job,
   * xem docs/performance.md):
   *  1. `skip/take` kèm join khiến TypeORM chạy `SELECT DISTINCT … FROM (SELECT <mọi cột,
   *     gồm description/requirement> …)` rồi mới lấy dữ liệu — DISTINCT + sort trên toàn bộ
   *     hàng rộng (~165ms/lần). Join duy nhất là company (ManyToOne, không nhân dòng) nên
   *     `offset/limit` trực tiếp là đúng và đi theo index `IDX_jobs_open_created_id`.
   *     `id` là tie-breaker để phân trang ổn định khi trùng giá trị sort.
   *  2. Đếm bằng `COUNT(*)` trên `jobs`, không join company và không `COUNT(DISTINCT id)`
   *     (cần sort toàn bộ id) — chạy song song với query lấy dữ liệu.
   */
  async search(
    filters: JobFilters,
    pagination: PaginationOptions,
    options: { summary?: boolean } = {}
  ): Promise<[Job[], number]> {
    return Promise.all([
      this.searchItems(filters, pagination, options),
      this.countMatching(filters),
    ]);
  }
}

export const jobRepository = new JobRepository();
