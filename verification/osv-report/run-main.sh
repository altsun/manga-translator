#!/usr/bin/env bash
set -euo pipefail
umask 077

# ADMISSION_BEGIN
[[ "$#" == 0 && "${GITHUB_REPOSITORY-}" == altsun/manga-translator &&
   "${GITHUB_REF-}" == refs/heads/fork-main && "${GITHUB_EVENT_NAME-}" == push &&
   "${GITHUB_SHA-}" =~ ^[0-9a-f]{40}$ ]] || {
  printf '%s\n' 'NOT SCANNED (out-of-scope event)'
  exit 2
}
# ADMISSION_END

python3 -B verification/osv-report/push-event.py || exit 2

# SCOPE_BEGIN
scope_path() {
  case "$1" in
    root) printf '%s\n' package-lock.json ;;
    uploader) printf '%s\n' verification/release-auto-publisher/uploader/package-lock.json ;;
    *) return 2 ;;
  esac
}
# SCOPE_END

# VERDICT_BEGIN
scope_verdict() {
  local coverage_status="$1" coverage="$2" verdict_status="$3" code="$4" verdict="$5"
  if [[ "$coverage_status" == 0 && "$coverage" == 'TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT;'* ]]; then
    case "$verdict_status:$code:$verdict" in
      '2:0:NO MATCHES (ADVISORY MATCH COVERAGE UNVERIFIED)')
        printf '%s\n' 'NO KNOWN FINDINGS (same-run npm advisory tuple agreement)'
        return 0 ;;
      '0:1:FINDINGS') printf '%s\n' FINDINGS; return 0 ;;
    esac
  fi
  if [[ "$verdict" == FINDINGS ]]; then
    printf '%s\n' 'FINDINGS (advisory match coverage unverified)'
  elif [[ "$verdict" == 'NO MATCHES (ADVISORY MATCH COVERAGE UNVERIFIED)' ]]; then
    printf '%s\n' "$verdict"
  else
    printf '%s\n' 'NOT SCANNED (scanner or independent receipt incomplete)'
  fi
  return 2
}
# VERDICT_END

# IDENTITY_BEGIN
coverage_identity() {
  local coverage="$1" commit="$2" image="$3" lock_sha="$4" db_sha="$5" receipt_sha="$6"
  [[ "$coverage" == "TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT; commit=$commit; image=$image; lock-sha256=$lock_sha; archive-sha256=$db_sha; receipt-sha256=$receipt_sha;"* ]]
}
# IDENTITY_END

# CANONICAL_OBSERVATION_BEGIN
canonical_observation() {
  local status="$1" text="$2" commit="$3" image="$4" lock="$5" db="$6" receipt="$7" prefix rest pattern
  case "$status" in
    0) prefix='TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT' ;;
    2) prefix='MISMATCH OR UNSUPPORTED' ;;
    *) return 1 ;;
  esac
  prefix="$prefix; commit=$commit; image=$image; lock-sha256=$lock; archive-sha256=$db; receipt-sha256=$receipt;"
  [[ "$text" == "$prefix"* ]] || return 1
  rest=${text#"$prefix"}
  pattern='^ archive-ids=[0-9]+; locked-pairs=[0-9]+; relevant-ids=[0-9]+; relevant-comparisons=[0-9]+; unresolved=[0-9]+; expected-tuples=[0-9]+; scanner-tuples=[0-9]+; missing=[0-9]+; unexpected=[0-9]+$'
  [[ ${#text} -le 2048 && "$rest" =~ $pattern ]]
}
# CANONICAL_OBSERVATION_END

# GUARD_RECEIPT_BEGIN
identity_scope_ok() {
  local status="$1" text="$2" scope="$3" commit="$4" db_sha="$5" lock_sha="$6"
  local pattern="^IDENTITY GUARD PASS; commit=$commit; archive-sha256=$db_sha; root-lock-sha256=([0-9a-f]{64}); uploader-lock-sha256=([0-9a-f]{64}); root-pairs=[1-9][0-9]*; uploader-pairs=[1-9][0-9]*; records=[1-9][0-9]*; unresolved=0; reasons=\{\}$"
  [[ "$status" == 0 && "$text" =~ $pattern ]] || return 1
  case "$scope" in
    root) [[ "${BASH_REMATCH[1]}" == "$lock_sha" ]] ;;
    uploader) [[ "${BASH_REMATCH[2]}" == "$lock_sha" ]] ;;
    *) return 1 ;;
  esac
}
# GUARD_RECEIPT_END

commit=$(git rev-parse HEAD)
[[ "$commit" == "$GITHUB_SHA" ]] || { echo 'NOT SCANNED (checkout mismatch)'; exit 2; }
image='ghcr.io/google/osv-scanner:v2.8.0@sha256:50fc3820dc8119bb4475c8d2ae4a0c9483b66335595a9e0efa4dad230faa5b90'
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
cache="$temp/cache"
db="$cache/osv-scalibr/npm/all.zip"
headers="$temp/npm.headers"
mkdir -p "$(dirname "$db")"
# Only the fixed public npm advisory object is requested; no package identities.
if ! status=$(curl -q --silent --fail --proto '=https' --max-time 180 \
    --max-filesize 536870912 --dump-header "$headers" --output "$db" \
    --write-out '%{http_code}' https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip) ||
   [[ "$status" != 200 || ! -s "$db" ]] ||
   ! timeout 120s python3 -B verification/osv-report/report.py db "$headers" "$db" npm; then
  echo 'root: NOT SCANNED (fresh intact database unavailable)'
  echo 'uploader: NOT SCANNED (fresh intact database unavailable)'
  exit 2
fi
db_sum=$(sha256sum -- "$db")
db_sha=${db_sum%% *}
chmod a-w -- "$db"
chmod -R a+rX "$cache"
identity_status=0
identity=$(timeout 120s python3 -B verification/osv-report/identity-check.py \
  --commit "$commit" --archive "$db" --archive-sha256 "$db_sha" --diagnostic-file "$temp/identity.json" 2>/dev/null) || {
    identity_status=$?
    identity=${identity:-'IDENTITY GUARD HOLD (incomplete input)'}
}
printf 'npm identity coverage: %s\n' "$identity"
if [[ -f "$temp/identity.json" ]]; then
  printf 'npm identity diagnostics: '
  cat -- "$temp/identity.json"
else
  echo 'npm identity diagnostics: UNAVAILABLE'
fi
if ! timeout 180s docker pull --platform=linux/amd64 "$image" >"$temp/pull.log" 2>&1; then
  echo 'root: NOT SCANNED (pinned scanner unavailable)'
  echo 'uploader: NOT SCANNED (pinned scanner unavailable)'
  exit 2
fi

report_scope() {
  local scope="$1" path mode slot tracked exported lock_sum lock_sha code verdict verdict_status coverage coverage_status result result_text receipt_sum receipt_sha
  path=$(scope_path "$scope") || return 2
  slot="$temp/$scope"
  tracked="$slot/tracked/package-lock.json"
  exported="$slot/locks/package-lock.json"
  mkdir -p "$slot/tracked" "$slot/locks" || return 2
  mode=$(git ls-tree "$commit" -- "$path" | cut -d' ' -f1) || return 2
  if [[ "$mode" != 100644 ]] || ! git show "$commit:$path" >"$tracked" ||
     ! python3 -B verification/osv-report/report.py prepare "$tracked" "$exported" >/dev/null 2>&1 ||
     ! cmp -s "$tracked" "$exported"; then
    printf '%s: NOT SCANNED (exact tracked lock unavailable)\n' "$scope"
    return 2
  fi
  printf '\n' >"$slot/locks/osv-scanner.toml" || return 2
  chmod a-w -- "$exported" "$slot/locks/osv-scanner.toml" "$tracked" || return 2
  chmod -R a+rX "$slot/locks" || return 2
  lock_sum=$(sha256sum -- "$exported") || return 2
  lock_sha=${lock_sum%% *}
  code=0
  timeout 180s docker run --rm --platform=linux/amd64 --network=none --cap-drop=ALL --read-only \
    --security-opt=no-new-privileges --user 65534:65534 \
    --tmpfs /tmp:rw,nosuid,nodev --env HOME=/tmp --env OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db \
    --mount "type=bind,src=$slot/locks,dst=/locks,readonly" \
    --mount "type=bind,src=$cache,dst=/db,readonly" \
    --workdir /locks "$image" scan source --offline --all-packages --format=json --verbosity=warn \
    --config /locks/osv-scanner.toml --lockfile /locks/package-lock.json \
    >"$slot/report.json" 2>"$slot/scanner.log" || code=$?
  verdict_status=0
  verdict=$(python3 -B verification/osv-report/report.py package-lock.json "$code" \
    "$slot/report.json" "$slot/scanner.log" "$tracked" 2>/dev/null) || verdict_status=$?
  coverage_status=2
  coverage='NOT VERIFIED (staging identity unavailable)'
  if cmp -s "$tracked" "$exported" && [[ "$(git rev-parse HEAD)" == "$commit" ]]; then
    coverage_status=0
    coverage=$(timeout 120s python3 -B verification/osv-report/npm-coverage.py \
      --lock "$exported" --archive "$db" --archive-sha256 "$db_sha" \
      --receipt "$slot/report.json" --engine-exit "$code" --runner-summary \
      --lock-sha256 "$lock_sha" --headers "$headers" --stderr-file "$slot/scanner.log" \
      --commit "$commit" --image "$image" 2>/dev/null) || {
        coverage_status=$?
        coverage=${coverage:-'NOT VERIFIED (companion or scanner unavailable)'}
      }
  fi
  if [[ "$coverage_status" == 0 ]]; then
    receipt_sum=$(sha256sum -- "$slot/report.json") || return 2
    receipt_sha=${receipt_sum%% *}
    if ! coverage_identity "$coverage" "$commit" "$image" "$lock_sha" "$db_sha" "$receipt_sha"; then
      coverage_status=2
      coverage='NOT VERIFIED (scope receipt identity mismatch)'
    fi
  fi
  # Preserve canonical and validated scanner observations before the identity
  # disposition, without allowing either diagnostic to change authorization.
  if [[ -f "$slot/report.json" ]]; then
    receipt_sum=$(sha256sum -- "$slot/report.json") || return 2
    receipt_sha=${receipt_sum%% *}
    if canonical_observation "$coverage_status" "$coverage" "$commit" "$image" "$lock_sha" "$db_sha" "$receipt_sha"; then
      printf '%s canonical comparator: %s\n' "$scope" "$coverage"
    else
      printf '%s canonical comparator: UNAVAILABLE\n' "$scope"
    fi
    printf '%s scanner receipt diagnostics: ' "$scope"
    timeout 30s python3 -B verification/osv-report/diagnostic.py --lock "$tracked" \
      --receipt "$slot/report.json" --engine-exit "$code" --scope "$scope" \
      --commit "$commit" --archive-sha256 "$db_sha" --lock-sha256 "$lock_sha" \
      --receipt-sha256 "$receipt_sha" 2>/dev/null || echo 'UNAVAILABLE'
  fi
  # Identity ambiguity in either locked inventory blocks same-run completion.
  if ! identity_scope_ok "$identity_status" "$identity" "$scope" "$commit" "$db_sha" "$lock_sha"; then
    coverage_status=2
    coverage='NOT VERIFIED (npm advisory identity guard incomplete)'
  fi
  result=0
  result_text=$(scope_verdict "$coverage_status" "$coverage" "$verdict_status" "$code" "$verdict") || result=$?
  printf '%s (%s): %s\n%s coverage: %s\n' "$scope" "$path" "$result_text" "$scope" "$coverage"
  return "$result"
}

# Both exact scopes are required. A failure never suppresses the other receipt.
# AGGREGATE_BEGIN
incomplete=0
for scope in root uploader; do
  report_scope "$scope" || incomplete=1
done
exit "$((incomplete * 2))"
# AGGREGATE_END
