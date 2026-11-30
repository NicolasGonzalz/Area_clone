-- Une base par candidat : les comptages de lignes de attacks.sh restent séparés.
CREATE DATABASE fastify;
CREATE DATABASE fastapi;
CREATE DATABASE gochi;
CREATE DATABASE fastify_hardened;

\c fastify
CREATE TABLE workflows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, definition jsonb NOT NULL);
\c fastapi
CREATE TABLE workflows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, definition jsonb NOT NULL);
\c gochi
CREATE TABLE workflows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, definition jsonb NOT NULL);
\c fastify_hardened
CREATE TABLE workflows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, definition jsonb NOT NULL);
