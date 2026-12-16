-- Local demo only. Never expose this cluster or reuse these roles in production.
CREATE ROLE slook_migrator LOGIN PASSWORD 'dev-owner' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE slook_identity LOGIN PASSWORD 'dev-identity' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE slook_app LOGIN PASSWORD 'dev-app' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE slook_local OWNER slook_migrator;
\connect slook_local
CREATE EXTENSION IF NOT EXISTS vector;
