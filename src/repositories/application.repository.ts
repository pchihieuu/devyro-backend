import { AppDataSource } from "../config/database.config";
import { Application, ApplicationStatus } from "../entities/Application.entity";
import { In, FindOptionsWhere, Not } from "typeorm";
import { getSkip } from "../utils/pagination.util";
import { GetMyApplicationsQuery } from "../validators/application.validator";

const JOB_LIST_SELECT = {
  id: true,
  title: true,
  location: true,
  type: true,
  companyId: true,
  isClosed: true,
} as const;

const JOB_DETAIL_SELECT = {
  id: true,
  title: true,
  companyId: true,
  isClosed: true,
  location: true,
  type: true,
  salaryMin: true,
  salaryMax: true,
} as const;

const APPLICANT_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
  resume: true,
} as const;

type ApplicationWritableFields = Omit<Application, "job" | "applicant">;
export class ApplicationRepository {
  private repo = AppDataSource.getRepository(Application);

  // ---- write ops ----

  create(data: Partial<ApplicationWritableFields>): Application {
    return this.repo.create(data);
  }

  async save(application: Application): Promise<Application> {
    return this.repo.save(application);
  }

  async update(
    id: string,
    data: Partial<ApplicationWritableFields>
  ): Promise<void> {
    await this.repo.update(id, data);
  }

  // ---- single-record reads ----

  async findById(id: string): Promise<Application | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByIdAndApplicant(
    id: string,
    applicantId: string
  ): Promise<Application | null> {
    return this.repo.findOne({ where: { id, applicantId } });
  }

  async findByJobAndApplicant(
    jobId: string,
    applicantId: string
  ): Promise<Application | null> {
    return this.repo.findOne({ where: { jobId, applicantId } });
  }

  async findStatusByJobAndApplicant(
    jobId: string,
    applicantId: string
  ): Promise<Pick<Application, "status"> | null> {
    return this.repo.findOne({
      where: { jobId, applicantId },
      select: ["status"],
    });
  }

  async findByIdWithApplicant(id: string): Promise<Application | null> {
    return this.repo.findOne({ where: { id }, relations: ["applicant"] });
  }

  /** Dùng cho triggerAIAnalysis / updateApplicationStatus - cần job.company.employerId */
  async findByIdWithJobAndCompany(id: string): Promise<Application | null> {
    return this.repo.findOne({
      where: { id },
      relations: ["job", "job.company"],
    });
  }

  /** Dùng cho getApplicationById - full detail cho cả applicant & employer view */
  async findByIdWithJobAndApplicant(id: string): Promise<Application | null> {
    return this.repo.findOne({
      where: { id },
      relations: ["job", "job.company", "applicant"],
      select: { job: JOB_DETAIL_SELECT, applicant: APPLICANT_SELECT },
    });
  }

  async findAiFieldsById(id: string): Promise<Application | null> {
    return this.repo.findOne({
      where: { id },
      select: ["aiMatchingScore", "aiMatchingAnalysis", "aiAnalyzedAt"],
    });
  }

  // ---- list reads ----

  /**
   * status không truyền -> ẩn Withdrawn khỏi list mặc định.
   * status đã được validate là ApplicationStatus hợp lệ ở validator layer,
   * không cần check lại "enumValue" như trước (dead code, 2 nguồn validate).
   */
  async findAndCountByApplicant(
    applicantId: string,
    { page, limit, sortBy, order, status }: GetMyApplicationsQuery
  ): Promise<[Application[], number]> {
    const where: FindOptionsWhere<Application> = status
      ? { applicantId, status }
      : { applicantId, status: Not(ApplicationStatus.WITHDRAWN) };

    return this.pageWithRelations(where, sortBy, order, page, limit);
  }

  /**
   * Phân trang 2 bước thay cho `findAndCount({ relations, skip, take })`: TypeORM sinh
   * `SELECT DISTINCT … (subquery mọi cột + join)` rồi mới lấy dữ liệu, và `COUNT(DISTINCT id)`
   * có join — đều quét/sort toàn bộ đơn của ứng viên. Ở đây:
   *   1. lấy id của trang (không join → LIMIT/OFFSET đi theo index (applicantId, createdAt)),
   *   2. nạp quan hệ chỉ cho ≤ `limit` id đó, rồi xếp lại đúng thứ tự trang,
   *   3. đếm bằng COUNT thường (không join), chạy song song với bước 1.
   */
  private async pageWithRelations(
    where: FindOptionsWhere<Application>,
    sortBy: string,
    order: "ASC" | "DESC",
    page: number,
    limit: number
  ): Promise<[Application[], number]> {
    const [idRows, total] = await Promise.all([
      this.repo.find({
        where,
        select: { id: true },
        order: { [sortBy]: order, id: order },
        skip: getSkip(page, limit),
        take: limit,
      }),
      this.repo.count({ where }),
    ]);
    if (idRows.length === 0) return [[], total];

    const ids = idRows.map((r) => r.id);
    const rows = await this.repo.find({
      where: { id: In(ids) },
      relations: ["job", "job.company"],
      select: { job: JOB_LIST_SELECT },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return [ids.map((id) => byId.get(id)!).filter(Boolean), total];
  }

  async findByJobExcludingWithdrawn(jobId: string): Promise<Application[]> {
    return this.repo.find({
      where: { jobId, status: Not(ApplicationStatus.WITHDRAWN) },
      relations: ["job", "applicant"],
      select: {
        job: {
          id: true,
          title: true,
          location: true,
          category: true,
          type: true,
          isClosed: true,
        },
        applicant: APPLICANT_SELECT,
      },
      order: { aiMatchingScore: "DESC", createdAt: "DESC" },
    });
  }

  /**
   * Trạng thái đơn ứng tuyển của ứng viên cho ĐÚNG các job của trang đang trả về
   * (bản cũ tải toàn bộ đơn của ứng viên mỗi lần xem danh sách job).
   */
  async findStatusMapAmong(
    applicantId: string,
    jobIds: string[]
  ): Promise<Record<string, string>> {
    if (jobIds.length === 0) return {};
    const applications = await this.repo.find({
      where: { applicantId, jobId: In(jobIds) },
      select: ["jobId", "status"],
    });
    return applications.reduce(
      (map, app) => {
        map[app.jobId] = app.status;
        return map;
      },
      {} as Record<string, string>
    );
  }
}

export const applicationRepository = new ApplicationRepository();
