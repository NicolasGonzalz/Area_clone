#!/usr/bin/env bash
# Questions 2, 4 et 5 : CVE des images, appels sortants simultanés, coût (code, build, image, démarrage, RAM).
# Prérequis : Docker seulement. Lancer depuis n'importe où ; les services sont (re)construits ici.
# Sortie : tableau Markdown sur stdout + bench/results/measure.md
set -euo pipefail
export LC_NUMERIC=C
cd "$(dirname "$0")/.."

declare -A PORT=([fastify]=3001 [fastapi]=3002 [go-chi]=3003)
declare -A SOURCES=([fastify]=fastify/src [fastapi]=fastapi/app [go-chi]=go-chi/main.go)
CANDIDATES=(fastify fastapi go-chi)
FANOUT_N=500
TRIVY=aquasec/trivy:0.76.2
CLOC=aldanial/cloc:2.12

now_ms() { echo $(( $(date +%s%N) / 1000000 )); }

lines_of_code() {
  docker run --rm -v "$PWD:/w:ro" -w /w "$CLOC" --json --quiet "${SOURCES[$1]}" | jq '.SUM.code'
}

build_seconds() {
  local start; start=$(now_ms)
  docker compose build --no-cache --quiet "$1" >/dev/null 2>&1
  awk -v ms=$(( $(now_ms) - start )) 'BEGIN {printf "%.1f", ms/1000}'
}

image_mb() {
  docker image inspect --format '{{.Size}}' "poc-backend-$1" | awk '{printf "%.0f", $1/1000000}'
}

# "<paquets> <HIGH> <CRITICAL>" pour l'image telle qu'elle serait livrée (OS + bibliothèques).
trivy_scan() {
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v poc-trivy-cache:/root/.cache \
    "$TRIVY" image --quiet --list-all-pkgs --format json "poc-backend-$1" |
    jq -r '[([.Results[]?.Packages[]?] | length),
            ([.Results[]?.Vulnerabilities[]? | select(.Severity=="HIGH")] | length),
            ([.Results[]?.Vulnerabilities[]? | select(.Severity=="CRITICAL")] | length)] | @tsv'
}

# Temps entre "docker compose start" et le premier /health en 200.
cold_start_ms() {
  docker compose stop "$1" >/dev/null 2>&1
  local start; start=$(now_ms)
  docker compose start "$1" >/dev/null 2>&1
  until curl -sf "localhost:${PORT[$1]}/health" >/dev/null; do sleep 0.01; done
  echo $(( $(now_ms) - start ))
}

ram_mb() {
  docker stats --no-stream --format '{{.MemUsage}}' "poc-backend-$1-1" | awk '{print $1}'
}

# Un essai sur un conteneur fraîchement redémarré : un essai raté ne pollue pas le suivant.
fanout_ms() {
  docker compose restart "$1" >/dev/null 2>&1
  until curl -sf "localhost:${PORT[$1]}/health" >/dev/null; do sleep 0.01; done
  local body code time
  body=$(mktemp)
  read -r code time < <(curl -s -o "$body" -w '%{http_code} %{time_total}' "localhost:${PORT[$1]}/fanout?n=$FANOUT_N")
  if [ "$code" = 200 ]; then jq '.ms' "$body"; else printf 'échec HTTP %s après %.1f s' "$code" "$time"; fi
  rm -f "$body"
}

docker compose up -d --wait postgres mock-slow >/dev/null 2>&1
mkdir -p bench/results
{
  echo "Machine : $(nproc) cœurs, $(awk '/MemTotal/ {printf "%.0f Go", $2/1048576}' /proc/meminfo), Docker $(docker version --format '{{.Server.Version}}'). Exécuté le $(date -Iseconds)."
  echo "Fan-out : $FANOUT_N appels simultanés vers un service qui répond en 200 ms (minimum théorique ≈ 200 ms)."
  echo
  echo "| Mesure | fastify | fastapi | go-chi |"
  echo "|---|---|---|---|"
  declare -A loc build size pkgs high crit cold idle fan peak
  for c in "${CANDIDATES[@]}"; do
    loc[$c]=$(lines_of_code "$c")
    build[$c]=$(build_seconds "$c")
    size[$c]=$(image_mb "$c")
    read -r pkgs[$c] high[$c] crit[$c] < <(trivy_scan "$c")
    docker compose up -d "$c" >/dev/null 2>&1
    cold[$c]=$(cold_start_ms "$c")
    sleep 3
    idle[$c]=$(ram_mb "$c")
    fan[$c]="$(fanout_ms "$c") / $(fanout_ms "$c") / $(fanout_ms "$c")"
    peak[$c]=$(ram_mb "$c")
  done
  row() { printf '| %s |' "$1"; shift; for v in "$@"; do printf ' %s |' "$v"; done; echo; }
  row "Lignes de code (sans blancs ni commentaires)" "${loc[fastify]}" "${loc[fastapi]}" "${loc[go-chi]}"
  row "Build sans cache (s)" "${build[fastify]}" "${build[fastapi]}" "${build[go-chi]}"
  row "Taille de l'image (Mo)" "${size[fastify]}" "${size[fastapi]}" "${size[go-chi]}"
  row "Paquets dans l'image (OS + libs)" "${pkgs[fastify]}" "${pkgs[fastapi]}" "${pkgs[go-chi]}"
  row "CVE HIGH / CRITICAL (Trivy)" "${high[fastify]} / ${crit[fastify]}" "${high[fastapi]} / ${crit[fastapi]}" "${high[go-chi]} / ${crit[go-chi]}"
  row "Démarrage à froid jusqu'au 1er /health (ms)" "${cold[fastify]}" "${cold[fastapi]}" "${cold[go-chi]}"
  row "RAM au repos" "${idle[fastify]}" "${idle[fastapi]}" "${idle[go-chi]}"
  row "Fan-out $FANOUT_N appels, 3 essais à froid (ms)" "${fan[fastify]}" "${fan[fastapi]}" "${fan[go-chi]}"
  row "RAM après fan-out" "${peak[fastify]}" "${peak[fastapi]}" "${peak[go-chi]}"
} | tee bench/results/measure.md
