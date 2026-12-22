#!/usr/bin/env bash
# Database backup: pg_dump (custom format, compressed) from the running compose stack into $BACKUP_DIR, keeps the
# newest $BACKUP_KEEP files, prints the checksum, and optionally hands the file to $BACKUP_UPLOAD_CMD (e.g. an
# rclone or cloud CLI command configured by the owner) for off-site copies. Schedule it (cron/systemd timer).
#
# Environment: COMPOSE_FILE (default docker-compose.prod.yml) · ENV_FILE (default .deploy/prod.env) ·
#   COMPOSE_PROJECT · BACKUP_DIR (default backups) · BACKUP_KEEP (default 14) · BACKUP_UPLOAD_CMD (optional)
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.deploy/prod.env}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
KEEP="${BACKUP_KEEP:-14}"
project=()
[ -n "${COMPOSE_PROJECT:-}" ] && project=(-p "$COMPOSE_PROJECT")
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

file="$BACKUP_DIR/db-$(date -u +%Y%m%dT%H%M%SZ).dump"
API_IMAGE="${API_IMAGE:-unused}" WEB_IMAGE="${WEB_IMAGE:-unused}" docker compose ${project[@]+"${project[@]}"} -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
  exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6 --no-owner' >"$file.partial"
mv "$file.partial" "$file"
[ -s "$file" ] || { echo "backup: empty dump" >&2; rm -f "$file"; exit 1; }
sum=$( (shasum -a 256 "$file" 2>/dev/null || sha256sum "$file") | cut -d' ' -f1)
echo "backup: $file $(wc -c <"$file" | tr -d ' ') bytes sha256=$sum"

# Retention: newest $KEEP dumps stay.
ls -1t "$BACKUP_DIR"/db-*.dump | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; echo "backup: pruned $old"; done

if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  # shellcheck disable=SC2086 # the owner-configured command is intentionally word-split
  $BACKUP_UPLOAD_CMD "$file"
  echo "backup: uploaded off-site"
fi
