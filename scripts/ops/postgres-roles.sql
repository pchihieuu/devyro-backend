-- Tách quyền Postgres theo nguyên tắc tối thiểu. Chạy bằng superuser/owner, MỘT lần:
--   psql "$ADMIN_URL" -v dbname=job_portal -v app_password='...' -v migrator_password='...' \
--        -v exporter_password='...' -f scripts/ops/postgres-roles.sql
--
--  jobportal_app       : API lúc chạy — chỉ DML, KHÔNG tạo/xoá bảng, không superuser
--  jobportal_migrator  : chạy migration (DDL) — dùng DB_MIGRATION_USERNAME/PASSWORD ở job `migrate`
--  jobportal_exporter  : postgres_exporter — chỉ đọc số liệu giám sát (pg_monitor)
--
-- Nếu DB đã có bảng do user khác sở hữu, chuyển sở hữu cho migrator để các migration sau chạy được:
--   REASSIGN OWNED BY <owner_cũ> TO jobportal_migrator;   (kiểm tra kỹ trước khi chạy)
-- Trên Supabase/managed: role `postgres` không phải superuser thật; dùng SQL editor và bỏ qua phần không hỗ trợ.

CREATE ROLE jobportal_migrator LOGIN PASSWORD :'migrator_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE jobportal_app      LOGIN PASSWORD :'app_password'      NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE jobportal_exporter LOGIN PASSWORD :'exporter_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;

GRANT CONNECT ON DATABASE :"dbname" TO jobportal_migrator, jobportal_app, jobportal_exporter;
GRANT CREATE, USAGE ON SCHEMA public TO jobportal_migrator;
GRANT USAGE ON SCHEMA public TO jobportal_app;
GRANT pg_monitor TO jobportal_exporter;

-- Migration cần CREATE EXTENSION (uuid-ossp, pg_trgm): tạo sẵn bằng superuser để migrator khỏi cần quyền đó.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Quyền cho bảng ĐÃ có…
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO jobportal_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO jobportal_app;
-- …và cho bảng do migration SAU NÀY tạo (owner là migrator).
ALTER DEFAULT PRIVILEGES FOR ROLE jobportal_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO jobportal_app;
ALTER DEFAULT PRIVILEGES FOR ROLE jobportal_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO jobportal_app;

-- Giữ app khỏi những thứ không cần.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
