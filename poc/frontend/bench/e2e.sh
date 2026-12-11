#!/usr/bin/env bash
# Questions 1 (XSS) et 3 (accessibilité, clavier, 2 langues) : mêmes tests Playwright sur les 4 candidats.
# Prérequis : Docker seulement.
# Sortie : tableau Markdown sur stdout + bench/results/e2e.md (détail brut : bench/results/e2e.json)
set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p bench/results

docker compose up -d --build react vue svelte htmx >/dev/null 2>&1 || { echo "build des apps en échec" >&2; exit 1; }
docker compose --profile e2e build e2e >/dev/null 2>&1 || { echo "build de l'image e2e en échec" >&2; exit 1; }
docker compose --profile e2e run --rm --user "$(id -u):$(id -g)" e2e
status=$?

{
  echo "Playwright 1.65.1 (Chromium) + axe-core, tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa. Exécuté le $(date -Iseconds)."
  echo
  echo "| Test | react | vue | svelte | htmx |"
  echo "|---|---|---|---|---|"
  jq -r '
    [.suites[].suites[] | .title as $app | .specs[] | {app: $app, title, ok}]
    | group_by(.title)[]
    | "| \(.[0].title) | "
      + ([("react","vue","svelte","htmx") as $a | (map(select(.app == $a))[0].ok | if . then "OK" else "**ÉCHEC**" end)] | join(" | "))
      + " |"' bench/results/e2e.json
} | tee bench/results/e2e.md
exit $status
