#!/usr/bin/env bash
# Quality gates G1–G10 (factory docs/architecture/quality-gates.md). Same commands locally and in CI.
#
#   scripts/gate.sh <gate>...      build lint unit integration contract security security-fast e2e a11y perf docs
#   scripts/gate.sh slice          G1–G5, G6 fast, G7          (slice complete)
#   scripts/gate.sh pr             G1–G7                       (merge to main; CI)
#   scripts/gate.sh release        G1–G8, G10 (G9 = reviewer agent)  (release candidate, A3)
#
# Writes .factory/reports/gate-<name>-<UTC>.md (one line per check + trimmed failures); full logs in .factory/logs/.
# Exit code 0 only if every check passed. Bash 3.2 compatible (macOS).
#
# Environment:
#   E2E_PROJECTS     Playwright projects for G7 (default "chromium"; nightly: "chromium firefox webkit mobile")
#   PERF_PROFILE     k6 profile for G8: load (default) | smoke
#   GATE_KEEP_STACK  1 = leave the gate's compose stack running afterwards (debugging)
#   GATE_REUSE_STACK 1 = test on a stack that is there already (debugging; its data is from earlier runs)
#   GATE_SCOPE       set by this script: on (slice/pr, with docs/design/slice-scope.yaml) = only the cumulative increment
#                    scope is required (Must ACs, contract operations); off (release, default) = everything
#   GATE_INCREMENT   overrides `increment:` in .factory/state.yaml (the current increment) for one run
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Shared, stack-agnostic half of the gate contract (factory core/gates/lib; do not edit the copy).
# shellcheck source=lib/gate-lib.sh
. "$ROOT/scripts/lib/gate-lib.sh"

# The gate stack is isolated from the developer's own stack: own project, own ports, throwaway .env.example values.
GATE_PROJECT="${GATE_PROJECT:-gate-$(basename "$ROOT" | tr -c 'a-z0-9\n' '-')}"
GATE_PORT="${GATE_PORT:-18080}"
GATE_URL="http://localhost:$GATE_PORT"
GATE_MAILPIT_PORT="${GATE_MAILPIT_PORT:-18025}"
MAILPIT_URL="http://localhost:$GATE_MAILPIT_PORT"
ADMIN_PASSWORD="" # set by ensure_admin_password from the set-password email; shell variable only, never written down
STACK_UP=0
STACK_NEW=0
STACK_OURS=0 # 1 = this run started the stack, so this run takes it down
RAN_INTEGRATION=0
REDOCLY_CLI="@redocly/cli@2.97.0" # pinned; bump deliberately
NODE_ENGINES_FILE="frontend/package.json" # preflight: Angular CLI's supported Node range

npm_ci() {
  local dir="$1"
  shift
  (cd "$dir" && npm ci --no-audit --no-fund "$@")
}

# As a check: a failed install must be in the report, not end the gate before there is one.
node_deps() {
  local dir="$ROOT/$1" name="$1"
  shift # the rest goes to npm ci
  if [ ! -d "$dir/node_modules" ] || [ "$dir/package-lock.json" -nt "$dir/node_modules/.package-lock.json" ]; then
    check "deps-$name" "Dependencies installed (npm ci in $name/)" npm_ci "$dir" "$@"
  fi
}

# The gate stack raises the per-IP sign-in limits (one E2E or k6 run signs in many times from one address) and the
# sign-up email limit (E2E customers share one mailbox through "+" addresses), points
# emailed links at its own port, uses its own Mailpit port and allows more captured messages (L-32 count cap).
compose() {
  WEB_PORT="$GATE_PORT" DB_PORT="${GATE_DB_PORT:-15432}" LOGIN_RATE_LIMIT=600r/m LOGIN_RATE_BURST=100 \
    APP_LOGIN_IP_LIMIT=100000 APP_CONFIRMATION_EMAIL_LIMIT=100000 APP_PUBLIC_BASE_URL="$GATE_URL" MAILPIT_PORT="$GATE_MAILPIT_PORT" MAILPIT_MAX_MESSAGES=5000 \
    docker compose -p "$GATE_PROJECT" --env-file "$ROOT/.env.example" "$@"
}

admin_email() { grep -E '^APP_ADMIN_EMAIL=' "$ROOT/.env.example" | cut -d= -f2-; }

# The first admin has no password in any file (ADR-004): activate it through the set-password email in Mailpit and
# keep the random password in ADMIN_PASSWORD for E2E (E2E_ADMIN_PASSWORD) and k6 (K6_ADMIN_PASSWORD).
ensure_admin_password() {
  [ -n "$ADMIN_PASSWORD" ] && return 0
  need node
  ADMIN_PASSWORD="$(BASE_URL="$GATE_URL" MAILPIT_URL="$MAILPIT_URL" ADMIN_EMAIL="$(admin_email)" node "$ROOT/scripts/lib/bootstrap-admin.mjs")" || return 1
  [ -n "$ADMIN_PASSWORD" ]
}

# Its database would hold what earlier runs left: lists grow past a page, and one-time emails have been used (PD-41).
# A volume alone is enough for that. A stack that was there is never this run's to remove (STACK_NEW=0).
stack_is_new() {
  local containers volumes
  STACK_NEW=1
  containers=$(compose --profile full ps -a -q) || return 1
  volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$GATE_PROJECT") || return 1
  [ -n "$containers$volumes" ] || return 0
  STACK_NEW=0
  [ "${GATE_REUSE_STACK:-0}" != 1 ] || return 0
  echo "Error: a stack named $GATE_PROJECT is there already, or its data is, and results on that prove nothing."
  echo "Remove it (docker compose -p $GATE_PROJECT down -v), or give this run its own GATE_PROJECT, GATE_PORT,"
  echo "GATE_DB_PORT and GATE_MAILPIT_PORT. For debugging only: GATE_REUSE_STACK=1."
  return 1
}

stack_up() {
  [ "$STACK_UP" = 1 ] && return 0
  need docker
  log "starting gate stack ($GATE_PROJECT on :$GATE_PORT)"
  # Looked at twice: at once, and again after the build, which gives another run minutes to start its own.
  stack_is_new || return 1
  if { compose --profile full build && stack_is_new && STACK_OURS="$STACK_NEW" &&
    compose --profile full up -d --wait --wait-timeout 300; } >"$LOGS/stack-up.log" 2>&1; then
    STACK_UP=1
  else
    # Into the gate report: why it failed, not only that it did. Before the container logs, which have errors of their own.
    echo "The stack did not start (whole log: .factory/logs/stack-up.log)"
    grep -E 'server returned error|Failed to fetch|ERROR|failed to solve|unhealthy|exited \(|already allocated|already in use|^Error: ' "$LOGS/stack-up.log" | tail -n 20 || true
    compose --profile full logs --no-color --tail 200 >>"$LOGS/stack-up.log" 2>&1 || true
    stack_down # the containers, ports and database volume would outlive the run
    return 1
  fi
}

stack_down() {
  if [ "$STACK_OURS" = 1 ] && [ "${GATE_KEEP_STACK:-0}" != 1 ]; then
    # After a failure the containers' logs are the only witness of what the server did.
    [ "$FAILED" = 0 ] || compose --profile full logs --no-color --timestamps >"$LOGS/stack.log" 2>&1 || true
    compose --profile full --profile perf down -v --remove-orphans >/dev/null 2>&1 || true
    STACK_OURS=0
  fi
}
trap stack_down EXIT

# ---------------------------------------------------------------- G1 build

gate_build() {
  check G1-backend "Backend compiles and packages (javac -Werror)" \
    bash -c 'cd backend && ./mvnw -B -ntp package -DskipTests -Dspotless.check.skip=true -Djacoco.skip=true'
  node_deps frontend
  check G1-frontend "Frontend production build (strict TS, budgets)" bash -c 'cd frontend && npm run build'
}

# ---------------------------------------------------------------- G2 lint & format

gate_lint() {
  check G2-backend-format "Backend formatting (Spotless, palantir-java-format)" \
    bash -c 'cd backend && ./mvnw -B -ntp spotless:check'
  check G2-migrations "No migration drops or deletes without the owner's approval (X-db-destructive)" \
    node scripts/lib/destructive-migrations.mjs
  node_deps frontend
  check G2-frontend-format "Frontend formatting (Prettier)" bash -c 'cd frontend && npm run format:check'
  check G2-frontend-lint "Frontend lint (angular-eslint, Sheriff boundaries)" bash -c 'cd frontend && npm run lint'
  check G2-frontend-arch "Frontend architecture rules" bash -c 'cd frontend && npm run test:arch'
  check G2-tooling-format "E2E, perf and gate scripts formatting (Prettier)" \
    frontend/node_modules/.bin/prettier --check "e2e/**/*.ts" "perf/*.js" "scripts/lib/*.mjs" "screen-reader/**/*.{ts,mjs}"
  node_deps e2e
  check G2-e2e-types "E2E TypeScript check" bash -c 'cd e2e && npm run typecheck'
  if [ -d screen-reader ]; then
    # No install scripts, as in its workflow: a dependency would download a video encoder that a type check doesn't need.
    node_deps screen-reader --ignore-scripts
    check G2-screen-reader-types "Screen reader tests TypeScript check" bash -c 'cd screen-reader && npm run typecheck'
  else
    skip G2-screen-reader-types "No screen-reader folder"
  fi
}

# ---------------------------------------------------------------- G3 unit

gate_unit() {
  if [ "$RUN_INTEGRATION" = 1 ]; then
    skip G3-backend "Backend unit tests: run with coverage in G4 (mvn verify)"
  else
    check G3-backend "Backend unit tests (JUnit, Mockito, ArchUnit, Modulith)" \
      bash -c 'cd backend && ./mvnw -B -ntp test -Dspotless.check.skip=true -Djacoco.skip=true'
  fi
  node_deps frontend
  check G3-frontend "Frontend unit tests + coverage (≥70% overall)" bash -c 'cd frontend && npm run test:ci'
  check G3-frontend-stores "Frontend stores/services coverage ≥80%" node scripts/lib/frontend-coverage.mjs 80
}

# ---------------------------------------------------------------- G4 integration

gate_integration() {
  need docker
  check G4-backend "Backend unit + integration tests on PostgreSQL 18 (Testcontainers), JaCoCo ≥80% services / ≥70% overall" \
    bash -c 'cd backend && ./mvnw -B -ntp verify -Dspotless.check.skip=true'
  RAN_INTEGRATION=1
}

# ---------------------------------------------------------------- G5 contract

gate_contract() {
  check G5-lint "OpenAPI contract lint (Redocly)" npx -y "$REDOCLY_CLI" lint docs/design/api/openapi.yaml
  if [ "$RAN_INTEGRATION" = 1 ]; then
    skip G5-runtime "Runtime API matches the contract: ContractConformanceIT ran in G4"
  else
    need docker
    check G5-runtime "Runtime API matches the contract (ContractConformanceIT)" \
      bash -c 'cd backend && ./mvnw -B -ntp verify -Dtest=NONE -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=ContractConformanceIT -Djacoco.skip=true -Dspotless.check.skip=true'
  fi
  node_deps frontend
  check G5-client "Generated TypeScript client is up to date" bash -c 'cd frontend && npm run api:check'
}

# ---------------------------------------------------------------- G6 security

gate_security_fast() {
  need docker
  check G6-secrets "No secrets in the working tree (gitleaks)" scan_secrets
  node_deps frontend
  check G6-npm-audit "No high/critical advisories in production npm deps" \
    bash -c 'cd frontend && npm audit --omit=dev --audit-level=high'
}

gate_security() {
  gate_security_fast
  check G6-spotbugs "SpotBugs + FindSecBugs (backend SAST)" \
    bash -c 'cd backend && ./mvnw -B -ntp compile spotbugs:check -Dspotless.check.skip=true'
  check G6-semgrep "Semgrep OSS rules (Java, TypeScript, OWASP Top 10): no ERROR findings" scan_semgrep \
    "--config p/java --config p/typescript --config p/owasp-top-ten" \
    "--exclude node_modules --exclude target --exclude dist --exclude frontend/src/app/api --exclude *.spec.ts --exclude *Test.java --exclude *IT.java"
  # Maven deps resolve from the local repository filled by G1/G4; the image scan checks the jars actually shipped.
  check G6-trivy-fs "Trivy: dependency vulnerabilities and misconfigurations (HIGH/CRITICAL)" scan_trivy_fs
  check G6-trivy-image "Trivy: container images (HIGH/CRITICAL)" scan_images
  check G6-licenses "Dependency licences: no forbidden/restricted (policy: core/gates)" scan_licenses
  check G6-stack "Full stack starts healthy for DAST" stack_up
  if [ "$STACK_UP" = 1 ]; then
    check G6-dast "OWASP ZAP baseline scan: no FAIL/WARN outside .zap/rules.tsv" scan_dast "${GATE_PROJECT}_default" "http://web:8080/"
  else
    skip G6-dast "DAST: stack did not start"
  fi
}

scan_images() {
  # --pull: scan what a fresh build ships (current base image patches), not a stale local base layer.
  compose --profile full build --pull api web &&
    scan_trivy_images "$GATE_PROJECT-api" "$GATE_PROJECT-web"
}

# ---------------------------------------------------------------- G7 E2E + a11y

run_playwright() {
  local projects="" project
  for project in ${E2E_PROJECTS:-chromium}; do projects="$projects --project=$project"; done
  # shellcheck disable=SC2086 # word splitting of $projects is intended
  (cd e2e && E2E_BASE_URL="$GATE_URL" E2E_MAILPIT_URL="$MAILPIT_URL" E2E_ADMIN_EMAIL="$(admin_email)" \
    E2E_ADMIN_PASSWORD="$ADMIN_PASSWORD" npx playwright test $projects "$@")
}

gate_e2e() {
  node_deps e2e
  check G7-browsers "Playwright browsers installed" install_browsers
  check G7-stack "Full stack starts healthy (docker compose)" stack_up
  if [ "$STACK_UP" = 1 ]; then
    check G7-admin "First admin activated through the set-password email in Mailpit" ensure_admin_password
    check G7-e2e "E2E flows + axe WCAG 2.2 A/AA + no console/CSP errors" run_playwright
    # The visual container shares the web container's network, so Mailpit is reachable by its service name.
    check G7-visual "Visual regression (Playwright image, committed baselines)" run_visual "${GATE_PROJECT}-web-1" \
      -e "E2E_ADMIN_EMAIL=$(admin_email)" -e "E2E_ADMIN_PASSWORD=$ADMIN_PASSWORD" -e "E2E_MAILPIT_URL=http://mailpit:8025"
    check G7-trace "Every Must acceptance criterion has a passing test" node scripts/lib/traceability.mjs
  else
    skip G7-e2e "E2E: stack did not start"
  fi
}

gate_a11y() {
  node_deps e2e
  check G7-stack "Full stack starts healthy (docker compose)" stack_up
  if [ "$STACK_UP" = 1 ]; then
    check G7-admin "First admin activated through the set-password email in Mailpit" ensure_admin_password
    check G7-a11y "Accessibility scans (axe WCAG 2.2 A/AA)" run_playwright --grep @a11y
  else
    skip G7-a11y "Accessibility scans: stack did not start"
  fi
}

# ---------------------------------------------------------------- G8 performance

# Before Lighthouse as well as k6: an empty page is not the page people load.
seed_perf() {
  compose exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <perf/seed.sql
}

run_k6() {
  mkdir -p perf/results &&
    compose --profile perf run --rm -e PROFILE="${PERF_PROFILE:-load}" -e K6_ADMIN_PASSWORD="$ADMIN_PASSWORD" k6
}

gate_perf() {
  check G8-stack "Full stack starts healthy (docker compose)" stack_up
  if [ "$STACK_UP" = 1 ]; then
    check G8-admin "First admin activated through the set-password email in Mailpit" ensure_admin_password
    check G8-seed "Data volume loaded (perf/seed.sql)" seed_perf
    check G8-lighthouse "Lighthouse budgets (lighthouserc.json)" scan_lighthouse "${GATE_PROJECT}-web-1"
    check G8-k6 "k6 ${PERF_PROFILE:-load}: read p95<500ms, write p95<800ms, errors<1%, checks>99%" run_k6
  else
    skip G8-k6 "Lighthouse and k6: stack did not start"
  fi
}

# ---------------------------------------------------------------- G10 docs & operability

health() {
  curl -fsS "$GATE_URL/healthz" && compose ps --format '{{.Service}} {{.Health}}' | tee /dev/stderr | awk '$2 != "healthy" {bad=1} END {exit bad}'
}

gate_docs() {
  check G10-readme "README documents prerequisites, run, configuration, gates, operations" readme_sections
  check G10-stack "Stack starts from the README command (docker compose --profile full up)" stack_up
  if [ "$STACK_UP" = 1 ]; then
    check G10-health "All services healthy" health
    check G10-admin "First admin activated through the set-password email in Mailpit" ensure_admin_password
    node_deps e2e
    check G10-smoke "Smoke E2E (@smoke)" run_playwright --grep @smoke
  fi
}

gate_main "$@"
