#!/usr/bin/env bash
# Questions 1 bis (lint anti-échappatoire), 2 (dépendances) et 4 (coût).
# Prérequis : Docker seulement. Sortie : tableau Markdown sur stdout + bench/results/measure.md
set -euo pipefail
export LC_NUMERIC=C
cd "$(dirname "$0")/.."

CANDIDATES=(react vue svelte)
CLOC=aldanial/cloc:2.12

now_ms() { echo $(( $(date +%s%N) / 1000000 )); }

lines_of_code() {
  docker run --rm -v "$PWD:/w:ro" -w /w "$CLOC" --json --quiet "$1/src" "$1/index.html" "$1/vite.config.js" | jq '.SUM.code'
}

build_seconds() {
  local start; start=$(now_ms)
  docker compose build --no-cache --quiet "$1" >/dev/null 2>&1
  awk -v ms=$(( $(now_ms) - start )) 'BEGIN {printf "%.1f", ms/1000}'
}

# "<Ko JS bruts> <Ko JS gzip -9>" de ce que nginx sert réellement.
bundle_kb() {
  docker run --rm --entrypoint sh "poc-frontend-$1" -c '
    raw=0; gz=0
    for f in /usr/share/nginx/html/assets/*.js; do
      raw=$((raw + $(wc -c < "$f"))); gz=$((gz + $(gzip -9 -c "$f" | wc -c)))
    done
    echo "$raw $gz"' | awk '{printf "%.1f %.1f\n", $1/1000, $2/1000}'
}

# Installe les dépendances dans un conteneur jetable puis sort, séparés par des tabulations :
# paquets installés (total, prod), audit HIGH/CRITICAL (total, prod), erreurs du lint et leurs règles.
deps_audit_lint() {
  docker run --rm -e NPM_CONFIG_UPDATE_NOTIFIER=false -v "$PWD/$1:/src:ro" node:22-alpine sh -c '
    cp -r /src /w && cd /w && rm -rf node_modules dist
    npm ci --no-audit --no-fund --loglevel=error >/dev/null
    total=$(( $(npm ls --all --parseable | wc -l) - 1 ))
    prod=$(( $(npm ls --all --omit=dev --parseable | wc -l) - 1 ))
    audit_all=$(npm audit --json | node -p "const v=JSON.parse(require(\"fs\").readFileSync(0)).metadata.vulnerabilities; v.high+\" / \"+v.critical")
    audit_prod=$(npm audit --omit=dev --json | node -p "const v=JSON.parse(require(\"fs\").readFileSync(0)).metadata.vulnerabilities; v.high+\" / \"+v.critical")
    lint=$(npx eslint -f json src | node -p "const r=JSON.parse(require(\"fs\").readFileSync(0)).flatMap(f=>f.messages.map(m=>(m.ruleId??\"FATAL:\"+m.message)+\" @ \"+f.filePath.split(\"/\").pop())); r.length+\" : \"+r.join(\", \")")
    printf "%s\t%s\t%s\t%s\t%s\n" "$total" "$prod" "$audit_all" "$audit_prod" "$lint"'
}

mkdir -p bench/results
{
  echo "Machine : $(nproc) cœurs, $(awk '/MemTotal/ {printf "%.0f Go", $2/1048576}' /proc/meminfo), Docker $(docker version --format '{{.Server.Version}}'). Exécuté le $(date -Iseconds)."
  echo
  echo "| Mesure | react | vue | svelte |"
  echo "|---|---|---|---|"
  declare -A loc build raw gz total prod audit_all audit_prod lint
  for c in "${CANDIDATES[@]}"; do
    loc[$c]=$(lines_of_code "$c")
    build[$c]=$(build_seconds "$c")
    read -r raw[$c] gz[$c] < <(bundle_kb "$c")
    IFS=$'\t' read -r total[$c] prod[$c] audit_all[$c] audit_prod[$c] lint[$c] < <(deps_audit_lint "$c")
  done
  row() { printf '| %s |' "$1"; shift; for v in "$@"; do printf ' %s |' "$v"; done; echo; }
  row "Lignes de code (src + index.html + vite.config.js)" "${loc[react]}" "${loc[vue]}" "${loc[svelte]}"
  row "Build Docker sans cache (s)" "${build[react]}" "${build[vue]}" "${build[svelte]}"
  row "JS servi, brut (Ko)" "${raw[react]}" "${raw[vue]}" "${raw[svelte]}"
  row "JS servi, gzip -9 (Ko)" "${gz[react]}" "${gz[vue]}" "${gz[svelte]}"
  row "Paquets installés (total)" "${total[react]}" "${total[vue]}" "${total[svelte]}"
  row "Paquets installés (prod)" "${prod[react]}" "${prod[vue]}" "${prod[svelte]}"
  row "npm audit HIGH / CRITICAL (total)" "${audit_all[react]}" "${audit_all[vue]}" "${audit_all[svelte]}"
  row "npm audit HIGH / CRITICAL (prod)" "${audit_prod[react]}" "${audit_prod[vue]}" "${audit_prod[svelte]}"
  row "Lint anti-échappatoire : erreurs" "${lint[react]}" "${lint[vue]}" "${lint[svelte]}"
} | tee bench/results/measure.md
