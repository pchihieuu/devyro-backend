import { AppDataSource } from "../config/database.config";
import { SavedJob } from "../entities/SavedJob.entity";
import { In, FindOptionsOrder } from "typeorm";
import { PaginationOptions, getSkip } from "../utils/pagination.util";
import { CreateSavedJobData } from "../types/savedJob.types";

const JOB_SUMMARY_SELECT = {
  id: true,
  title: true,
  location: true,
  type: true,
  companyId: true,
  isClosed: true,
} as const;

export class SavedJobRepository {
  private repo = AppDataSource.getRepository(SavedJob);

  // ---- write ops ----

  create(data: CreateSavedJobData): SavedJob {
    return this.repo.create(data);
  }

  async save(savedJob: SavedJob): Promise<SavedJob> {
    return this.repo.save(savedJob);
  }

  async restore(id: string): Promise<void> {
    await this.repo.restore(id);
  }

  async softDelete(jobId: string, jobseekerId: string): Promise<void> {
    await this.repo.softDelete({ jobId, jobseekerId });
  }

  // ---- single-record reads ----

  async findById(id: string): Promise<SavedJob | null> {
    return this.repo.findOne({ where: { id } });
  }

  /**
   * Tìm theo jobId + jobseekerId, KỂ CẢ bản ghi đã soft-delete — dùng để phát hiện
   * case "save lại sau khi đã unsave" (deletedAt != null) để restore thay vì tạo
   * bản ghi trùng (vi phạm unique constraint jobId+jobseekerId nếu có).
   */
  async findOneWithDeleted(
    jobId: string,
    jobseekerId: string
  ): Promise<SavedJob | null> {
    return this.repo.findOne({
      where: { jobId, jobseekerId },
      withDeleted: true,
    });
  }

  /**
   * Tìm bản ghi ĐANG active (chưa soft-delete) theo jobId + jobseekerId — dùng bởi
   * job.service để đánh dấu isSaved khi trả job detail/list cho jobseeker.
   * Khác findOneWithDeleted ở chỗ mặc định TypeORM đã tự loại soft-delete rồi,
   * không cần withDeleted: true.
   */
  async findOneActive(
    jobId: string,
    jobseekerId: string
  ): Promise<SavedJob | null> {
    return this.repo.findOne({ where: { jobId, jobseekerId } });
  }

  /**
   * Danh sách jobId đã save của 1 jobseeker — dùng bởi job.service để đánh dấu
   * isSaved hàng loạt cho ĐÚNG các job của trang đang trả về (tránh N+1 query findOneActive từng
   * job, và tránh tải toàn bộ job đã lưu của người dùng — số đó tăng theo lịch sử người dùng).
   */
  async findSavedJobIdsAmong(
    jobseekerId: string,
    jobIds: string[]
  ): Promise<string[]> {
    if (jobIds.length === 0) return [];
    const savedJobs = await this.repo.find({
      where: { jobseekerId, jobId: In(jobIds) },
      select: ["jobId"],
    });
    return savedJobs.map((sj) => sj.jobId);
  }

  // ---- list reads ----

  /**
   * sortBy có thể là "title" — nhưng `title` là cột của Job, không phải SavedJob.
   * Không thể build order = { [sortBy]: order } phẳng như các module khác (sẽ lỗi
   * "column savedJob.title does not exist"), phải map sang order lồng qua relation
   * `job.title` khi sortBy === "title".
   */
  async findAndCountByJobseeker(
    jobseekerId: string,
    { page, limit, sortBy, order }: PaginationOptions
  ): Promise<[SavedJob[], number]> {
    const orderClause: FindOptionsOrder<SavedJob> =
      sortBy === "title"
        ? { job: { title: order } }
        : ({ [sortBy]: order } as FindOptionsOrder<SavedJob>);

    // Sắp theo `job.title` bắt buộc phải join → giữ đường cũ (hiếm dùng).
    if (sortBy === "title") {
      return this.repo.findAndCount({
        where: { jobseekerId },
        relations: ["job", "job.company"],
        select: { job: JOB_SUMMARY_SELECT },
        order: orderClause,
        skip: getSkip(page, limit),
        take: limit,
      });
    }

    // Phân trang 2 bước (xem ApplicationRepository.pageWithRelations): id trước, quan hệ sau,
    // COUNT không join — tránh `SELECT DISTINCT` trên subquery rộng của TypeORM.
    const [idRows, total] = await Promise.all([
      this.repo.find({
        where: { jobseekerId },
        select: { id: true },
        order: { [sortBy]: order, id: order } as FindOptionsOrder<SavedJob>,
        skip: getSkip(page, limit),
        take: limit,
      }),
      this.repo.count({ where: { jobseekerId } }),
    ]);
    if (idRows.length === 0) return [[], total];

    const ids = idRows.map((r) => r.id);
    const rows = await this.repo.find({
      where: { id: In(ids) },
      relations: ["job", "job.company"],
      select: { job: JOB_SUMMARY_SELECT },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return [ids.map((id) => byId.get(id)!).filter(Boolean), total];
  }
}

export const savedJobRepository = new SavedJobRepository();
