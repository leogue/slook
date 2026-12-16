-- Only loaded by the ephemeral test container; never on the development volume.
CREATE ROLE slook_migrator LOGIN PASSWORD 'test-owner' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE slook_app LOGIN PASSWORD 'test-reader' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE slook_fresh OWNER slook_migrator;
CREATE DATABASE slook_upgrade OWNER slook_migrator;
