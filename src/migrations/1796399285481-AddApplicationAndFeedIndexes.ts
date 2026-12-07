import { MigrationInterface, QueryRunner } from "typeorm";

export class AddApplicationAndFeedIndexes1796399285481 implements MigrationInterface {
  name = "AddApplicationAndFeedIndexes1796399285481";
  transaction = false;

  private readonly indexes: Array<[name: string, ddl: string]> = [
    [
      "IDX_applications_applicant_created",
      `"applications" ("applicantId", "createdAt" DESC, "id" DESC) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_applications_job_created",
      `"applications" ("jobId", "createdAt" DESC, "id" DESC) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_saved_jobs_seeker_created",
      `"saved_jobs" ("jobseekerId", "createdAt" DESC, "id" DESC) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_jobs_open_created_id",
      `"jobs" ("createdAt" DESC, "id") WHERE "isClosed" = false AND "deletedAt" IS NULL`,
    ],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, ddl] of this.indexes) {
      await queryRunner.query(
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${name}" ON ${ddl}`
      );
    }
    // Index cũ đã bị IDX_jobs_open_created_id thay thế hoàn toàn.
    await queryRunner.query(
      `DROP INDEX CONCURRENTLY IF EXISTS "IDX_jobs_open_created"`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // TypeORM mở transaction khi revert nên dùng CREATE/DROP INDEX thường (không CONCURRENTLY).
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_jobs_open_created" ON "jobs" ("createdAt" DESC) WHERE "isClosed" = false AND "deletedAt" IS NULL`
    );
    for (const [name] of [...this.indexes].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
  }
}
