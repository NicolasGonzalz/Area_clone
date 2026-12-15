#!/bin/sh
# PoC #108 : worker tué en plein run. Seul Docker est nécessaire (Linux : le conteneur Node joint Postgres par l'hôte).
# Utilise le Postgres de compose.yaml, dans une base à part (area_poc) : la base de dev n'est pas touchée.
# Écrit poc/worker-kill/results.md. Durée : environ 1 min, plus l'installation des dépendances au premier lancement.
set -eu
cd "$(dirname "$0")/../.."

docker compose up -d --wait postgres
docker compose exec -T postgres psql -U area -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'area_poc'" | grep -q 1 \
  || docker compose exec -T postgres createdb -U area area_poc

# node_modules dans un volume Docker : ceux de l'hôte (apps/server/node_modules) ne sont jamais remplacés. Le dossier
# est créé ici s'il manque : sinon Docker le créerait au nom de root.
mkdir -p apps/server/node_modules
docker run --rm --network host \
  -v "$PWD":/repo -v area_poc_node_modules:/repo/apps/server/node_modules \
  -w /repo/apps/server -e DATABASE_URL=postgres://area:area@localhost:5432/area_poc \
  -e OWNER="$(id -u):$(id -g)" \
  node:22-bookworm-slim sh -c "npm ci --no-audit --no-fund --loglevel=error && npx tsx src/db/migrate.ts \
    && npx tsx ../../poc/worker-kill/run.ts; status=\$?; chown \$OWNER ../../poc/worker-kill/results.md 2>/dev/null; exit \$status"
