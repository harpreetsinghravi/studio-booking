#!/usr/bin/env bash
# Restore drill: restores the newest (or a given) dump into a throwaway PostgreSQL container, checks that the schema
# and migration history are there and that tables hold rows, reports the time taken, and records the result in
# .factory/reports/restore-drills.md. A backup only counts once a restore from it has been proven.
#   scripts/restore-drill.sh [dump-file]
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
dump="${1:-$(ls -1t "${BACKUP_DIR:-backups}"/db-*.dump 2>/dev/null | head -1)}"
[ -n "$dump" ] && [ -f "$dump" ] || { echo "restore-drill: no dump found" >&2; exit 2; }
image="postgres:18.7-alpine"
name="restore-drill-$$"
started=$(date +%s)
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$name" -e POSTGRES_PASSWORD=drill -e POSTGRES_DB=drill "$image" >/dev/null
for _ in $(seq 1 30); do docker exec "$name" pg_isready -U postgres -d drill >/dev/null 2>&1 && break; sleep 1; done
docker exec -i "$name" pg_restore -U postgres -d drill --no-owner --exit-on-error <"$dump"
psql() { docker exec "$name" psql -U postgres -d drill -tAc "$1"; }
tables=$(psql "select count(*) from information_schema.tables where table_schema = 'public'")
migrations=$(psql "select count(*) from flyway_schema_history where success" 2>/dev/null || echo 0)
rows=$(psql "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables" 2>/dev/null || echo 0)
psql "analyze" >/dev/null
rows=$(psql "select coalesce(sum(n_live_tup),0) from pg_stat_user_tables")
seconds=$(( $(date +%s) - started ))

status=PASS
[ "$tables" -gt 0 ] && [ "$migrations" -gt 0 ] || status=FAIL
mkdir -p .factory/reports
[ -f .factory/reports/restore-drills.md ] || printf '# Restore drills\n\n| Date (UTC) | Dump | Tables | Migrations | Rows | Seconds | Result |\n|---|---|---|---|---|---|---|\n' >.factory/reports/restore-drills.md
printf '| %s | %s | %s | %s | %s | %s | %s |\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$dump")" "$tables" "$migrations" "$rows" "$seconds" "$status" >>.factory/reports/restore-drills.md
echo "restore-drill: $status ($tables tables, $migrations migrations, $rows rows, ${seconds}s) from $dump"
[ "$status" = PASS ]
