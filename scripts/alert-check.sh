#!/usr/bin/env bash
# Minimal symptom check (what users experience): GET $SMOKE_URL; on failure POST a JSON alert to $ALERT_WEBHOOK_URL
# (chat or email-relay webhook configured by the owner). Run every 1–5 minutes from a machine OTHER than the
# production host (cron), or use an external uptime service (operations-expertise tooling table).
set -uo pipefail
url="${SMOKE_URL:?set SMOKE_URL}"
if curl -fsS --max-time 10 -o /dev/null "$url"; then exit 0; fi
message="ALERT: $url failed at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "$message" >&2
if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
  curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "{\"text\": \"$message\"}" "$ALERT_WEBHOOK_URL" >/dev/null || echo "alert-check: webhook failed" >&2
fi
exit 1
