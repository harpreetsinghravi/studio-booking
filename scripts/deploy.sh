#!/usr/bin/env bash
# Deploys pinned images with the production compose file and rolls back automatically if the new version
# doesn't come up healthy or fails the smoke check. Production use requires the owner's A4 approval.
#
#   scripts/deploy.sh <api-image> <web-image>
#
# Environment:
#   DEPLOY_HOST   ssh target (user@host) for a remote Docker host; empty = this machine (rehearsals)
#   DEPLOY_ENV    env file with the production variables (default .deploy/prod.env; never committed)
#   DEPLOY_EDGE   1 = also run the Caddy TLS edge (profile "edge"); default 1
#   SMOKE_URL     URL that must answer 200 after deploy (default http://127.0.0.1:8080/healthz)
#   DEPLOY_PROJECT compose project name (default from the compose file)
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[ $# -eq 2 ] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
NEW_API="$1"
NEW_WEB="$2"
ENV_FILE="${DEPLOY_ENV:-.deploy/prod.env}"
STATE_DIR=".deploy"
SMOKE_URL="${SMOKE_URL:-http://127.0.0.1:8080/healthz}"
mkdir -p "$STATE_DIR"
[ -f "$ENV_FILE" ] || { echo "deploy: $ENV_FILE not found (copy .env.example and fill production values)" >&2; exit 2; }
[ -n "${DEPLOY_HOST:-}" ] && export DOCKER_HOST="ssh://$DEPLOY_HOST"

profiles=()
[ "${DEPLOY_EDGE:-1}" = 1 ] && profiles=(--profile edge)
project=()
[ -n "${DEPLOY_PROJECT:-}" ] && project=(-p "$DEPLOY_PROJECT")

compose() { docker compose ${project[@]+"${project[@]}"} -f docker-compose.prod.yml --env-file "$ENV_FILE" ${profiles[@]+"${profiles[@]}"} "$@"; }

up() { # api_image web_image
  API_IMAGE="$1" WEB_IMAGE="$2" compose up -d --wait --wait-timeout 180
}

smoke() {
  local i
  for i in 1 2 3 4 5 6 7 8 9 10; do
    curl -fsS -o /dev/null "$SMOKE_URL" && return 0
    sleep 3
  done
  return 1
}

PREVIOUS="$STATE_DIR/previous.env"
CURRENT="$STATE_DIR/current.env"
if [ -f "$CURRENT" ]; then cp "$CURRENT" "$PREVIOUS"; fi

echo "deploy: api=$NEW_API web=$NEW_WEB"
if up "$NEW_API" "$NEW_WEB" && smoke; then
  printf 'API_IMAGE=%s\nWEB_IMAGE=%s\nDEPLOYED_AT=%s\n' "$NEW_API" "$NEW_WEB" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$CURRENT"
  echo "deploy: healthy; previous version kept for rollback in $PREVIOUS"
  exit 0
fi

echo "deploy: new version unhealthy or smoke check failed; rolling back" >&2
if [ -f "$PREVIOUS" ]; then
  # shellcheck disable=SC1090
  . "$PREVIOUS"
  if up "$API_IMAGE" "$WEB_IMAGE" && smoke; then
    echo "deploy: rolled back to api=$API_IMAGE web=$WEB_IMAGE" >&2
  else
    echo "deploy: ROLLBACK FAILED; follow the runbook incident steps" >&2
  fi
  cp "$PREVIOUS" "$CURRENT"
else
  echo "deploy: no previous version recorded (first deploy); nothing to roll back to" >&2
fi
exit 1
