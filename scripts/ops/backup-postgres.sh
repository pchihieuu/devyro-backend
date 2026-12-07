#!/usr/bin/env bash
# Backup Postgres (pg_dump -Fc) + kiểm tra toàn vẹn + xoay vòng.
#
# Chế độ DOCKER (Postgres trong docker-compose.prod.yml, profile local-db):
#   MODE=docker ENV_FILE=.env.prod ./scripts/ops/backup-postgres.sh
# Chế độ DIRECT (Postgres managed/ngoài Docker; cần pg_dump cùng major version):
#   MODE=direct DATABASE_URL=postgresql://user:pass@host:5432/db ./scripts/ops/backup-postgres.sh
#
# Cron (mỗi ngày 02:30 UTC):  30 2 * * * cd /opt/devyro && ./scripts/ops/backup-postgres.sh >> /var/log/devyro-backup.log 2>&1
set -Eeuo pipefail
umask 077

MODE="${MODE:-docker}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/devyro}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
ENV_FILE="${ENV_FILE:-.env.prod}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${BACKUP_DIR}/devyro_${STAMP}.dump"

mkdir -p "$BACKUP_DIR"
exec 9>"${BACKUP_DIR}/.backup.lock"
flock -n 9 || { echo "[backup] đang có tiến trình backup khác, thoát"; exit 0; }

dc() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

echo "[backup] $(date -u +%FT%TZ) bắt đầu (mode=${MODE})"
if [ "$MODE" = "docker" ]; then
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
  dc exec -T db pg_dump -U "$DB_USERNAME" -d "$DB_DATABASE" -Fc --no-owner > "${OUT}.partial"
else
  : "${DATABASE_URL:?DATABASE_URL is required for MODE=direct}"
  pg_dump "$DATABASE_URL" -Fc --no-owner > "${OUT}.partial"
fi

# File rỗng/hỏng → fail to, không để lại bản "trông như" backup hợp lệ.
[ -s "${OUT}.partial" ] || { echo "[backup] LỖI: file rỗng"; rm -f "${OUT}.partial"; exit 1; }
if [ "$MODE" = "docker" ]; then
  dc exec -T db pg_restore --list < "${OUT}.partial" > /dev/null
else
  pg_restore --list "${OUT}.partial" > /dev/null
fi
mv "${OUT}.partial" "$OUT"
sha256sum "$OUT" > "${OUT}.sha256"
echo "[backup] OK: $OUT ($(du -h "$OUT" | cut -f1))"

# Đẩy ra ngoài máy (S3/rclone/scp...) — backup nằm cùng ổ với DB không phải backup.
if [ -n "${UPLOAD_CMD:-}" ]; then
  echo "[backup] upload: ${UPLOAD_CMD}"
  OUT="$OUT" bash -c "$UPLOAD_CMD"
fi

find "$BACKUP_DIR" -name 'devyro_*.dump*' -mtime +"$RETENTION_DAYS" -print -delete
echo "[backup] xong"
