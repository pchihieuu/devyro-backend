#!/usr/bin/env bash
# Chứng minh backup KHÔNG chỉ tồn tại mà còn restore được: khôi phục bản mới nhất
# vào một DB tạm, chạy vài truy vấn kiểm tra, rồi xoá DB tạm. Chạy định kỳ (vd hàng tuần).
#
#   MODE=docker ENV_FILE=.env.prod ./scripts/ops/restore-verify.sh [file.dump]
#   MODE=direct ADMIN_URL=postgresql://postgres:pw@host:5432/postgres ./scripts/ops/restore-verify.sh [file.dump]
set -Eeuo pipefail

MODE="${MODE:-docker}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/devyro}"
ENV_FILE="${ENV_FILE:-.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
FILE="${1:-$(ls -1t "$BACKUP_DIR"/devyro_*.dump 2>/dev/null | head -1)}"
[ -n "$FILE" ] && [ -f "$FILE" ] || { echo "Không tìm thấy file backup"; exit 1; }
[ -f "${FILE}.sha256" ] && (cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256")

SCRATCH="restore_verify_$(date -u +%s)"
dc() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

if [ "$MODE" = "docker" ]; then
  set -a; . "$ENV_FILE"; set +a
  psql_admin() { dc exec -T db psql -U "$DB_USERNAME" -d postgres -v ON_ERROR_STOP=1 "$@"; }
  psql_scratch() { dc exec -T db psql -U "$DB_USERNAME" -d "$SCRATCH" -At -v ON_ERROR_STOP=1 "$@"; }
  restore() { dc exec -T db pg_restore -U "$DB_USERNAME" -d "$SCRATCH" --no-owner --exit-on-error < "$FILE"; }
else
  : "${ADMIN_URL:?ADMIN_URL is required for MODE=direct}"
  BASE="${ADMIN_URL%/*}"
  psql_admin() { psql "$ADMIN_URL" -v ON_ERROR_STOP=1 "$@"; }
  psql_scratch() { psql "${BASE}/${SCRATCH}" -At -v ON_ERROR_STOP=1 "$@"; }
  restore() { pg_restore -d "${BASE}/${SCRATCH}" --no-owner --exit-on-error "$FILE"; }
fi

cleanup() { psql_admin -c "DROP DATABASE IF EXISTS \"$SCRATCH\"" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "[verify] tạo DB tạm $SCRATCH và restore $FILE"
psql_admin -c "CREATE DATABASE \"$SCRATCH\""
restore

tables=$(psql_scratch -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
users=$(psql_scratch -c "SELECT count(*) FROM users")
migrations=$(psql_scratch -c "SELECT count(*) FROM migrations")
last=$(psql_scratch -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1")
echo "[verify] tables=$tables users=$users migrations=$migrations last_migration=$last"

[ "$tables" -gt 10 ] && [ "$migrations" -gt 0 ] || { echo "[verify] LỖI: dữ liệu restore bất thường"; exit 1; }
echo "[verify] OK — backup restore được"
