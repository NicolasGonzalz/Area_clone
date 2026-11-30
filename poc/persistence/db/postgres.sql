-- File d'attente : un job doit être traité exactement une fois.
CREATE TABLE jobs (
  id serial PRIMARY KEY,
  status text NOT NULL,
  processed_count int NOT NULL DEFAULT 0
);
CREATE INDEX jobs_status_id ON jobs (status, id);

-- Déduplication : une occurrence externe ne crée qu'un seul run (contrainte UNIQUE).
CREATE TABLE trigger_events (
  id bigserial PRIMARY KEY,
  workflow_id int NOT NULL,
  external_id text NOT NULL,
  UNIQUE (workflow_id, external_id)
);
CREATE TABLE runs (id bigserial PRIMARY KEY, workflow_id int NOT NULL, external_id text NOT NULL);

-- Contrôle négatif : mêmes tables sans contrainte, dédup par « SELECT puis INSERT ».
CREATE TABLE trigger_events_naive (id bigserial PRIMARY KEY, workflow_id int NOT NULL, external_id text NOT NULL);
CREATE TABLE runs_naive (id bigserial PRIMARY KEY, workflow_id int NOT NULL, external_id text NOT NULL);

-- Injection : identifiants de test uniquement (en vrai : hash argon2id).
CREATE TABLE users (username text PRIMARY KEY, password text NOT NULL);
