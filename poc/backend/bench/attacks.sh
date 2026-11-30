#!/usr/bin/env bash
# Question 1 : les entrées invalides sont-elles rejetées (400, comme le contrat) sans rien stocker ?
# Prérequis : docker compose up -d --build (depuis poc/backend).
# Sortie : tableau Markdown sur stdout + bench/results/attacks.md
set -euo pipefail
cd "$(dirname "$0")/.."

declare -A PORT=([fastify]=3001 [fastapi]=3002 [go-chi]=3003 [fastify-hardened]=3004)
declare -A DB=([fastify]=fastify [fastapi]=fastapi [go-chi]=gochi [fastify-hardened]=fastify_hardened)
CANDIDATES=(fastify fastapi go-chi fastify-hardened)

NODE='{"service":"gmail","action":"new_mail"}'
STEP='{"service":"discord","action":"post"}'

declare -A CASES=(
  ["1. champ requis manquant (steps)"]="{\"name\":\"x\",\"trigger\":$NODE}"
  ["2. mauvais type (name = 123)"]="{\"name\":123,\"trigger\":$NODE,\"steps\":[$STEP]}"
  ["3. champ en trop (is_admin)"]="{\"name\":\"x\",\"trigger\":$NODE,\"steps\":[$STEP],\"is_admin\":true}"
  ["4. clé __proto__"]="{\"name\":\"x\",\"trigger\":$NODE,\"steps\":[$STEP],\"__proto__\":{\"is_admin\":true}}"
  ["5. liste steps vide"]="{\"name\":\"x\",\"trigger\":$NODE,\"steps\":[]}"
  ["6. JSON malformé"]="{\"name\":\"x\","
)
CASE_ORDER=("1. champ requis manquant (steps)" "2. mauvais type (name = 123)" "3. champ en trop (is_admin)" \
            "4. clé __proto__" "5. liste steps vide" "6. JSON malformé")

BIG_BODY=$(mktemp)
trap 'rm -f "$BIG_BODY"' EXIT
# 50 Mo : un nom géant dans un corps sinon valide.
{ printf '{"name":"'; head -c 52428800 /dev/zero | tr '\0' 'a'; printf '","trigger":%s,"steps":[%s]}' "$NODE" "$STEP"; } > "$BIG_BODY"

row_count() {
  docker compose exec -T postgres psql -U postgres -d "${DB[$1]}" -tAc "SELECT count(*) FROM workflows"
}

# Affiche "<code HTTP>, <ligne créée ou non>[, durée]" pour un candidat et un corps (fichier).
attack() {
  local candidate=$1 body_file=$2 before after code time
  before=$(row_count "$candidate")
  read -r code time < <(curl -s -o /dev/null -w '%{http_code} %{time_total}' \
    -H 'content-type: application/json' --data-binary "@$body_file" \
    "localhost:${PORT[$candidate]}/workflows")
  after=$(row_count "$candidate")
  local stored="aucune ligne"
  [ "$after" -gt "$before" ] && stored="LIGNE CRÉÉE"
  printf '%s, %s' "$code" "$stored"
  [ "$body_file" = "$BIG_BODY" ] && printf ', %ss' "$time"
  return 0
}

mkdir -p bench/results
{
  echo "Attendu par le contrat : **400** et aucune ligne créée en base. Exécuté le $(date -Iseconds)."
  echo
  echo "| Cas | fastify | fastapi | go-chi | fastify-hardened |"
  echo "|---|---|---|---|---|"
  BODY=$(mktemp)
  for name in "${CASE_ORDER[@]}"; do
    printf '%s' "${CASES[$name]}" > "$BODY"
    printf '| %s |' "$name"
    for c in "${CANDIDATES[@]}"; do printf ' %s |' "$(attack "$c" "$BODY")"; done
    echo
  done
  rm -f "$BODY"
  printf '| 7. corps de 50 Mo |'
  for c in "${CANDIDATES[@]}"; do printf ' %s |' "$(attack "$c" "$BIG_BODY")"; done
  echo
} | tee bench/results/attacks.md
