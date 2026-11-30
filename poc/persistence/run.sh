#!/usr/bin/env bash
# Relance tout le benchmark persistance. Seul Docker est nécessaire.
# Sorties : results/bench.md (4 bases) et results/orm.jsonl (Drizzle vs Prisma).
set -euo pipefail
cd "$(dirname "$0")"

docker compose up -d --build --wait postgres mysql mongo
mkdir -p results
docker compose build bench drizzle prisma
docker compose run --rm bench | tee results/bench.md
{
  docker compose run --rm drizzle
  docker compose run --rm prisma
} | tee results/orm.jsonl
