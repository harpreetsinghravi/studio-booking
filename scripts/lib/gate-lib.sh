# shellcheck shell=bash
# Shared gate library: the stack-agnostic half of the gate contract (docs/architecture/quality-gates.md,
# stack-selection.md §5). Source of truth: factory repo core/gates/lib/. Packs vendor a copy into
# templates/app/scripts/lib/ via core/scripts/sync-gate-lib.sh. Do not edit the copies.
#
# A pack's scripts/gate.sh sets ROOT, sources this file, defines gate_<name> functions for the gates it supports,
# optionally sets GATE_NA ("gate:reason;gate:reason") and NODE_ENGINES_FILE (package.json whose engines.node the
# running Node must satisfy; checked first), and ends with:  gate_main "$@"
# Bash 3.2 compatible (macOS).

GATE_LIB_VERSION=1

# Scanner pins (digest-pinned; bumped deliberately in the factory, then synced to packs).
GITLEAKS_IMAGE="ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"
TRIVY_IMAGE="aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
SEMGREP_IMAGE="semgrep/semgrep:1.190.0@sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402"
ZAP_IMAGE="ghcr.io/zaproxy/zaproxy:stable@sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c"
# Same Playwright version as the packs' E2E suites: consistent rendering for screenshots and Lighthouse everywhere.
PLAYWRIGHT_IMAGE="mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199"
LHCI_CLI="@lhci/cli@0.18.0"

REPORTS="$ROOT/.factory/reports"
LOGS="$ROOT/.factory/logs"
mkdir -p "$REPORTS" "$LOGS"
cd "$ROOT" || exit 2

STATUS_LINES=""
FAILURES=""
FAILED=0
RUN_INTEGRATION=0
GATE_NA="${GATE_NA:-}"
NODE_ENGINES_FILE="${NODE_ENGINES_FILE:-}"

log() { printf '\033[1m▸ %s\033[0m\n' "$*" >&2; }

# check <id> <description> <command...>: runs the command in this shell (so checks can set state), logs output,
# records PASS/FAIL. errexit is off inside `if`, so multi-step check functions chain with && / || return.
check() {
  local id="$1" description="$2" logfile started ended
  shift 2
  logfile="$LOGS/$id.log"
  log "$id: $description"
  started=$(date +%s)
  if "$@" >"$logfile" 2>&1; then
    ended=$(date +%s)
    STATUS_LINES="$STATUS_LINES| PASS | $id | $description | $((ended - started))s |
"
  else
    ended=$(date +%s)
    FAILED=1
    STATUS_LINES="$STATUS_LINES| **FAIL** | $id | $description | $((ended - started))s |
"
    FAILURES="$FAILURES
### $id: $description
Log: \`.factory/logs/$id.log\`

\`\`\`
$(first_failure "$logfile")
--- last 100 lines ---
$(tail -n 100 "$logfile" | sed -e 's/\x1b\[[0-9;]*m//g')
\`\`\`
"
    printf '  \033[31mFAIL\033[0m %s (see %s)\n' "$id" "${logfile#"$ROOT"/}" >&2
  fi
}

skip() {
  STATUS_LINES="$STATUS_LINES| SKIP | $1 | $2 | - |
"
}

first_failure() {
  local download='server returned error|HTTP/[0-9.]+ (429|5[0-9][0-9])' container='container .* (is unhealthy|exited \([0-9]+\))'
  local pattern='\[ERROR\] (Tests run:.*FAIL|Failed tests:|.*\.java:\[)|FAIL |✘|×|Error:|ERROR in|error TS|CRITICAL|HIGH:|leaks found|Finding:'
  # A download error that a retry got past is not the cause: when a container failed and the image build did not, name
  # the container.
  if grep -qE "$container" "$1" 2>/dev/null && ! grep -q 'failed to solve' "$1"; then
    pattern="$container"
  else
    pattern="$download|$pattern"
  fi
  grep -m1 -nE "$pattern" "$1" 2>/dev/null |
    sed -e 's/\x1b\[[0-9;]*m//g' | cut -c1-300 || true
}

need() { command -v "$1" >/dev/null 2>&1 || { echo "gate: '$1' is required (see README prerequisites)" >&2; exit 2; }; }

# ---------------------------------------------------------------- preflight: waivers (quality-gates.md §3)

preflight_waivers() {
  local file="$ROOT/.factory/waivers.yaml" today expired
  [ -f "$file" ] || return 0
  today=$(date -u +%Y-%m-%d)
  expired=$(awk -v today="$today" '/^[[:space:]-]*id:/{id=$NF} /expires:/{gsub(/["'\'']/,"",$NF); if ($NF < today) print id " expired " $NF}' "$file")
  if [ -n "$expired" ]; then
    echo "$expired"
    return 1
  fi
}

# ---------------------------------------------------------------- G6 scanners (stack-agnostic)

# Secrets in the working tree. Config: .gitleaks.toml at the app root.
scan_secrets() {
  docker run --rm -v "$ROOT:/repo:ro" "$GITLEAKS_IMAGE" dir /repo --config /repo/.gitleaks.toml --redact --no-banner --exit-code 1
}

# scan_semgrep "<--config ...>" "<--exclude ...>": ERROR-severity findings fail.
scan_semgrep() {
  # shellcheck disable=SC2086 # word splitting of config/exclude lists is intended
  docker run --rm -v "$ROOT:/src:ro" -w /src "$SEMGREP_IMAGE" semgrep scan --metrics=off --disable-version-check \
    $1 --severity ERROR --error $2
}

# Dependency vulnerabilities (lockfiles/manifests) and IaC misconfigurations, HIGH/CRITICAL with a fix.
# Mounts ~/.m2 and uses --offline-scan so Maven manifests resolve locally (Maven Central rate-limits scanners).
scan_trivy_fs() {
  docker run --rm -v "$ROOT:/src:ro" -v "${TRIVY_CACHE:-trivy-cache}":/root/.cache/trivy -v "$HOME/.m2:/root/.m2:ro" "$TRIVY_IMAGE" fs /src --quiet \
    --offline-scan --scanners vuln,misconfig --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 \
    --ignorefile /src/.trivyignore --skip-dirs '**/node_modules' --skip-dirs '**/target' --skip-dirs '**/dist'
}

# scan_trivy_images <image>...: local images, HIGH/CRITICAL with a fix.
scan_trivy_images() {
  local image
  for image in "$@"; do
    docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "${TRIVY_CACHE:-trivy-cache}":/root/.cache/trivy -v "$ROOT:/src:ro" \
      "$TRIVY_IMAGE" image --quiet --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 \
      --ignorefile /src/.trivyignore "$image" || return 1
  done
}

# Dependency licences: fails on forbidden/restricted licences (Trivy's Google-based classification: CRITICAL/HIGH).
# Licences with explicit linking permissions that the factory allows (LGPL used unmodified, GPL with the classpath
# exception) are listed in .trivy-licenses-allowed (comma-separated, with reasons in core/gates/README.md).
scan_licenses() {
  local allowed=""
  [ -f "$ROOT/.trivy-licenses-allowed" ] && allowed="--ignored-licenses $(grep -v '^#' "$ROOT/.trivy-licenses-allowed" | tr -d ' \n')"
  # shellcheck disable=SC2086 # $allowed is an optional flag pair
  docker run --rm -v "$ROOT:/src:ro" -v "${TRIVY_CACHE:-trivy-cache}":/root/.cache/trivy -v "$HOME/.m2:/root/.m2:ro" "$TRIVY_IMAGE" fs /src --quiet \
    --offline-scan --scanners license --severity HIGH,CRITICAL --exit-code 1 $allowed \
    --skip-dirs '**/node_modules' --skip-dirs '**/target' --skip-dirs '**/dist'
}

# DAST: OWASP ZAP baseline (passive scan after a short spider) against the running stack, inside its Docker network.
# Rules in .zap/rules.tsv (IGNORE only with a reason in .zap/README.md); any FAIL or WARN fails the check.
# scan_dast <docker-network> <target-url>
scan_dast() {
  local work="$LOGS/zap"
  rm -rf "$work" && mkdir -p "$work" && chmod 777 "$work"
  [ -f "$ROOT/.zap/rules.tsv" ] && cp "$ROOT/.zap/rules.tsv" "$work/rules.tsv"
  local rules=()
  [ -f "$work/rules.tsv" ] && rules=(-c rules.tsv)
  docker run --rm --network "$1" -v "$work:/zap/wrk:rw" "$ZAP_IMAGE" zap-baseline.py -t "$2" -m 1 ${rules[@]+"${rules[@]}"} -r zap-report.html -J zap-report.json
}

# Lighthouse CI (performance, accessibility, best practices, SEO budgets from $ROOT/lighthouserc.json) inside the
# Playwright image, in the network namespace of the container serving the site (so URLs are http://localhost:...,
# avoiding Chrome's HTTPS-first interstitial for plain-HTTP hostnames). scan_lighthouse <site-container>
scan_lighthouse() {
  local work="$LOGS/lighthouse"
  rm -rf "$work" && mkdir -p "$work" && chmod 777 "$work"
  cp "$ROOT/lighthouserc.json" "$work/lighthouserc.json"
  docker run --rm --network "container:$1" -v "$work:/work" -w /work "$PLAYWRIGHT_IMAGE" bash -lc \
    'export CHROME_PATH=$(ls -d /ms-playwright/chromium-*/chrome-linux*/chrome | head -1); npx -y '"$LHCI_CLI"' autorun --config=lighthouserc.json'
}

# Playwright tests tagged @visual inside the Playwright image (screenshots are only comparable when generated and
# checked in the same environment). Baselines live next to the tests, belong to the app and are committed. A check run
# never writes one: with none, or one missing, it fails. Only VISUAL_UPDATE=1 writes them, and a person or agent must
# then look at every PNG before committing. run_visual <site-container> [extra env assignments...]
run_visual() {
  local container="$1"
  shift
  local update="none"
  local how="VISUAL_UPDATE=1 scripts/gate.sh e2e, then open every new or changed PNG, check it shows the intended page, and commit"
  if [ "${VISUAL_UPDATE:-0}" = 1 ]; then
    update="changed"
  elif [ -z "$(find "$ROOT/e2e" -name node_modules -prune -o -path '*-snapshots/*.png' -print)" ]; then
    echo "No visual baselines yet. Create them: $how."
    return 1
  fi
  docker run --rm --network "container:$container" -v "$ROOT/e2e:/e2e" -w /e2e -e CI=1 -e VISUAL=1 \
    -e E2E_BASE_URL=http://localhost:8080 "$@" "$PLAYWRIGHT_IMAGE" \
    npx playwright test --project=chromium --grep @visual "--update-snapshots=$update" || {
    echo "Visual check failed. For a missing baseline or an intended change: $how."
    return 1
  }
}

# ---------------------------------------------------------------- G7 / G10 helpers

# Playwright browsers for $E2E_PROJECTS (chromium/mobile → chromium). CI (Linux) also needs system libraries.
install_browsers() {
  local browsers="" project deps=""
  for project in ${E2E_PROJECTS:-chromium}; do
    case "$project" in mobile | chromium) browsers="$browsers chromium" ;; *) browsers="$browsers $project" ;; esac
  done
  [ -n "${CI:-}" ] && deps="--with-deps"
  # shellcheck disable=SC2046,SC2086 # word splitting intended
  (cd "$ROOT/e2e" && npx playwright install $deps $(echo $browsers | tr ' ' '\n' | sort -u | tr '\n' ' '))
}

# G10: README documents what a new developer and an operator need.
readme_sections() {
  local heading missing=""
  for heading in "Prerequisites" "Run locally" "Configuration" "Quality gates" "Operations"; do
    grep -qiE "^#+ .*$heading" "$ROOT/README.md" || missing="$missing $heading"
  done
  [ -z "$missing" ] || { echo "README.md is missing sections:$missing"; return 1; }
}

# ---------------------------------------------------------------- slice scope (quality-gates.md §2b)

# Scope mode: slice/pr/merge check only the cumulative increment scope (docs/design/slice-scope.yaml up to the
# increment in .factory/state.yaml); release/all always check everything. Exports GATE_SCOPE (on|off) and
# GATE_SCOPE_FILE (operations in/out of scope, read by the pack's contract test). A single named gate runs full scope
# unless the caller exports GATE_SCOPE=on.
SCOPE_SUMMARY="scope: full (every Must AC and every operation)"

scope_resolve() {
  local out
  out=$(cd "$ROOT" && node scripts/lib/slice-scope.mjs resolve --out "$REPORTS/slice-scope.txt")
  local status=$?
  echo "$out"
  [ $status -eq 0 ] && SCOPE_SUMMARY=$(echo "$out" | head -n1)
  return $status
}

scope_setup() { # scope_setup <scoped-composite-requested 0|1> <full-composite-requested 0|1>
  local scoped="$1" full="$2"
  if [ "$full" = 1 ]; then export GATE_SCOPE=off
  elif [ "$scoped" = 1 ]; then export GATE_SCOPE=on
  else export GATE_SCOPE="${GATE_SCOPE:-off}"
  fi
  export GATE_SCOPE_FILE="$REPORTS/slice-scope.txt"
  rm -f "$GATE_SCOPE_FILE"
  if [ "$GATE_SCOPE" = on ] && [ -f "$ROOT/docs/design/slice-scope.yaml" ]; then
    check G0-scope "Slice scope valid and resolved (docs/design/slice-scope.yaml)" scope_resolve
  else
    # No scope file: nothing to narrow, so the contract test must run full scope too (it fails on GATE_SCOPE=on
    # with no GATE_SCOPE_FILE). Turn scope mode off rather than leave a dangling file reference.
    if [ "$GATE_SCOPE" = on ]; then SCOPE_SUMMARY="scope: full (no docs/design/slice-scope.yaml)"; export GATE_SCOPE=off; fi
    if [ "$full" = 1 ]; then SCOPE_SUMMARY="scope: full (release: every Must AC and every operation)"; fi
  fi
}

# ---------------------------------------------------------------- main

gate_usage() { sed -n '2,20p' "$ROOT/scripts/gate.sh" | sed 's/^# \{0,1\}//'; exit 2; }

na_reason() { # gate name → reason if the pack declared it not applicable
  echo "$GATE_NA" | tr ';' '\n' | awk -F: -v g="$1" '$1 == g { sub(/^[^:]*:/, ""); print; exit }'
}

gate_main() {
  [ $# -ge 1 ] || gate_usage
  local arg gates="" gate name started report reason scoped=0 full=0
  for arg in "$@"; do
    case "$arg" in
      slice) gates="$gates build lint integration unit contract security-fast e2e"; scoped=1 ;;
      pr | merge) gates="$gates build lint integration unit contract security e2e"; scoped=1 ;;
      # Every browser setup, required once per UI slice before its review closes (quality-gates.md §2a).
      browsers) gates="$gates e2e"; scoped=1; export E2E_PROJECTS="${E2E_PROJECTS:-chromium firefox webkit mobile}" ;;
      release | all) gates="$gates build lint integration unit contract security e2e perf docs"; full=1 ;;
      build | lint | unit | integration | contract | security | security-fast | e2e | a11y | perf | docs) gates="$gates $arg" ;;
      -h | --help) gate_usage ;;
      *) echo "gate: unknown gate '$arg'" >&2; gate_usage ;;
    esac
  done
  # Integration runs first in composites so unit/contract can reuse its results (pack decides how).
  case " $gates " in *" integration "*) RUN_INTEGRATION=1 ;; esac

  name=$(echo "$*" | tr ' ' '+')
  started=$(date -u +%Y-%m-%dT%H:%M:%SZ)

  check preflight-waivers "No expired waivers (.factory/waivers.yaml)" preflight_waivers
  if [ -n "$NODE_ENGINES_FILE" ]; then
    check preflight-node "Node.js satisfies $NODE_ENGINES_FILE engines.node" \
      node "$ROOT/scripts/lib/node-engines.mjs" "$ROOT/$NODE_ENGINES_FILE"
  fi
  scope_setup "$scoped" "$full"
  for gate in $gates; do
    reason=$(na_reason "$gate")
    if [ -n "$reason" ]; then
      skip "$gate" "not applicable to this stack: $reason"
      continue
    fi
    "gate_$(echo "$gate" | tr '-' '_')"
  done

  report="$REPORTS/gate-$name-$(date -u +%Y%m%dT%H%M%SZ).md"
  {
    echo "# Gate report: $name"
    echo
    echo "$SCOPE_SUMMARY"
    echo
    echo "Started $started · finished $(date -u +%Y-%m-%dT%H:%M:%SZ) · result **$([ "$FAILED" = 0 ] && echo PASS || echo FAIL)**"
    echo
    echo "| Result | Check | What | Time |"
    echo "|---|---|---|---|"
    printf '%s' "$STATUS_LINES"
    if [ "$FAILED" != 0 ]; then
      echo
      echo "## Failures"
      printf '%s\n' "$FAILURES"
    fi
  } >"$report"

  echo >&2
  grep -E '^\| (PASS|\*\*FAIL\*\*|SKIP) ' "$report" | awk -F'|' '{printf "%-10s %-22s %s\n", $2, $3, $4}' >&2
  echo "Report: ${report#"$ROOT"/}" >&2
  exit "$FAILED"
}
