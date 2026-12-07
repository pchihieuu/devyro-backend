import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Index cho tìm kiếm ILIKE '%x%' và các list mặc định.
 *
 * - pg_trgm + GIN: ILIKE '%từ khoá%' không dùng được btree (kể cả composite
 *   (title, location, category)) → seq scan. GIN trigram dùng được cho cả ILIKE.
 * - Partial index cho list mặc định: chỉ chứa dòng "đang mở/đã publish & chưa xoá"
 *   nên nhỏ và khớp đúng `WHERE ... ORDER BY createdAt DESC`.
 *
 * CREATE INDEX CONCURRENTLY không khoá ghi bảng nhưng KHÔNG chạy được trong
 * transaction → `transaction = false`. Nếu lệnh dừng giữa chừng sẽ để lại index
 * INVALID: DROP INDEX rồi chạy lại (IF NOT EXISTS không sửa được index INVALID).
 */
export class AddSearchAndListIndexes1791000000000 implements MigrationInterface {
  name = "AddSearchAndListIndexes1791000000000";
  transaction = false;

  private readonly indexes: Array<[name: string, ddl: string]> = [
    // ── jobs ──
    [
      "IDX_jobs_title_trgm",
      `"jobs" USING GIN ("title" gin_trgm_ops) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_jobs_location_trgm",
      `"jobs" USING GIN ("location" gin_trgm_ops) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_jobs_open_created",
      `"jobs" ("createdAt" DESC) WHERE "isClosed" = false AND "deletedAt" IS NULL`,
    ],
    // ── blog ──
    [
      "IDX_blog_posts_title_trgm",
      `"blog_posts" USING GIN ("title" gin_trgm_ops) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_blog_posts_excerpt_trgm",
      `"blog_posts" USING GIN ("excerpt" gin_trgm_ops) WHERE "deletedAt" IS NULL`,
    ],
    [
      "IDX_blog_posts_published_at",
      `"blog_posts" ("publishedAt" DESC) WHERE "status" = 'published' AND "deletedAt" IS NULL`,
    ],
    // ── users (tìm người để mời vào group/chat) ──
    ["IDX_users_name_trgm", `"users" USING GIN ("name" gin_trgm_ops)`],
    ["IDX_users_email_trgm", `"users" USING GIN ("email" gin_trgm_ops)`],
    ["IDX_users_username_trgm", `"users" USING GIN ("username" gin_trgm_ops)`],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    for (const [name, ddl] of this.indexes) {
      await queryRunner.query(
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${name}" ON ${ddl}`
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of [...this.indexes].reverse()) {
      // DROP INDEX thường (không CONCURRENTLY): TypeORM mở transaction khi revert nên
      // CONCURRENTLY sẽ lỗi. Khoá ngắn chấp nhận được cho thao tác rollback.
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
  }
}
