import { Job } from "../entities/Job.entity";
import { NotFoundError } from "../utils/errors";
import {
  buildPaginatedResult,
  PaginationOptions,
} from "../utils/pagination.util";
import { ensureOwnership } from "../utils/authorization.util";
import {
  jobRepository,
  JobRepository,
  JobFilters,
} from "../repositories/job.repository";
import {
  savedJobRepository,
  SavedJobRepository,
} from "../repositories/savedJob.repository";
import {
  applicationRepository,
  ApplicationRepository,
} from "../repositories/application.repository";
import {
  companyRepository,
  CompanyRepository,
} from "../repositories/company.repository";
import { companyService } from "./company.service";
import { JobWithExtras } from "../types/job.types";
import { cache } from "./cache.service";

/** Namespace cache cho tổng số job khớp bộ lọc; mọi thay đổi job đều invalidate. */
export const JOBS_COUNT_NS = "jobs-count";
const jobsCountTtl = (): number =>
  Number(process.env.CACHE_JOB_COUNT_TTL_S) || 60;

export class JobService {
  constructor(
    private readonly jobRepo: JobRepository = jobRepository,
    private readonly savedJobRepo: SavedJobRepository = savedJobRepository,
    private readonly applicationRepo: ApplicationRepository = applicationRepository,
    private readonly companyRepo: CompanyRepository = companyRepository
  ) {}

  async createJob(userId: string, jobData: Partial<Job>): Promise<Job> {
    const company = await this.companyRepo.findByEmployerId(userId);
    if (!company) {
      throw new NotFoundError(
        "Company profile not found. Please create a company profile first."
      );
    }

    const job = this.jobRepo.create({ ...jobData, companyId: company.id });
    const savedJob = await this.jobRepo.save(job);
    await companyService.updateCompanyStats(company.id);
    await cache.invalidate(JOBS_COUNT_NS);
    return savedJob;
  }

  async getJobs(
    filters: JobFilters & { userId?: string },
    pagination: PaginationOptions,
    options: { summary?: boolean } = {}
  ) {
    // Tổng số khớp bộ lọc là query đắt nhất của trang (đặc biệt với ILIKE trên keyword phổ biến)
    // mà hầu như không đổi trong vài chục giây → cache theo bộ lọc (KHÔNG gồm userId/phân trang).
    // Danh sách job thì luôn đọc mới. Job mới/đóng/xoá/sửa sẽ invalidate (xem các hàm ghi bên dưới);
    // trong trường hợp ngoại lệ (ghi từ nơi khác) số đếm lệch tối đa một TTL.
    const { userId, ...searchFilters } = filters;
    const [jobs, total] = await Promise.all([
      this.jobRepo.searchItems(searchFilters, pagination, options),
      cache.getOrSet(JOBS_COUNT_NS, searchFilters, jobsCountTtl(), () =>
        this.jobRepo.countMatching(searchFilters)
      ),
    ]);

    let jobsWithExtras: Job[] | JobWithExtras[] = jobs;
    if (userId && jobs.length > 0) {
      // Chỉ tra cứu cho các job của TRANG NÀY (≤ limit), không tải toàn bộ lịch sử người dùng.
      const pageJobIds = jobs.map((job) => job.id);
      const [savedJobIds, statusMap] = await Promise.all([
        this.savedJobRepo.findSavedJobIdsAmong(userId, pageJobIds),
        this.applicationRepo.findStatusMapAmong(userId, pageJobIds),
      ]);
      const saved = new Set(savedJobIds);
      jobsWithExtras = jobs.map(
        (job): JobWithExtras => ({
          ...job,
          isSaved: saved.has(job.id),
          applicationStatus: statusMap[job.id] || null,
        })
      );
    }

    return buildPaginatedResult(
      jobsWithExtras,
      total,
      pagination.page,
      pagination.limit
    );
  }

  async getJobsEmployer(employerId: string, pagination: PaginationOptions) {
    const { page, limit } = pagination;
    const company = await this.companyRepo.findByEmployerId(employerId);
    if (!company) return buildPaginatedResult<Job>([], 0, page, limit);

    const [jobs, total] = await this.jobRepo.findAndCountByCompany(
      company.id,
      pagination
    );
    return buildPaginatedResult(jobs, total, page, limit);
  }

  async getJobById(jobId: string, userId?: string): Promise<any> {
    const job = await this.jobRepo.findByIdWithCompanyDetail(jobId);
    if (!job) throw new NotFoundError("Job not found");

    let applicationStatus: string | null = null;
    let isSaved = false;

    if (userId) {
      const [application, savedJobRecord] = await Promise.all([
        this.applicationRepo.findStatusByJobAndApplicant(job.id, userId),
        this.savedJobRepo.findOneActive(job.id, userId),
      ]);
      applicationStatus = application?.status ?? null;
      isSaved = !!savedJobRecord;
    }

    return { ...job, applicationStatus, isSaved };
  }

  async updateJob(
    jobId: string,
    userId: string,
    updates: Partial<Job>
  ): Promise<Job> {
    const job = await this.getJobWithCompanyOrThrow(jobId);
    ensureOwnership(
      job.company.employerId,
      userId,
      "Not authorized to update this job"
    );
    Object.assign(job, updates);
    const saved = await this.jobRepo.save(job);
    await cache.invalidate(JOBS_COUNT_NS); // đổi title/location/... có thể đổi tập kết quả của bộ lọc
    return saved;
  }

  async deleteJob(jobId: string, userId: string): Promise<void> {
    const job = await this.getJobWithCompanyOrThrow(jobId);
    ensureOwnership(
      job.company.employerId,
      userId,
      "Not authorized to delete this job"
    );
    await this.jobRepo.softDelete(jobId);
    await companyService.updateCompanyStats(job.companyId);
    await cache.invalidate(JOBS_COUNT_NS);
  }

  async toggleJobStatus(
    jobId: string,
    userId: string
  ): Promise<{ message: string; isClosed: boolean }> {
    const job = await this.getJobWithCompanyOrThrow(jobId);
    ensureOwnership(
      job.company.employerId,
      userId,
      "Not authorized to modify this job"
    );

    job.isClosed = !job.isClosed;
    await this.jobRepo.save(job);
    await companyService.updateCompanyStats(job.companyId);
    await cache.invalidate(JOBS_COUNT_NS);

    return {
      message: job.isClosed
        ? "Job closed successfully"
        : "Job opened successfully",
      isClosed: job.isClosed,
    };
  }

  private async getJobWithCompanyOrThrow(jobId: string): Promise<Job> {
    const job = await this.jobRepo.findByIdWithCompany(jobId);
    if (!job) throw new NotFoundError("Job not found");
    return job;
  }
}

export const jobService = new JobService();
