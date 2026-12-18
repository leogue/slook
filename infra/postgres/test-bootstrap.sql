-- Only loaded by the ephemeral test container; never on the development volume.
CREATE ROLE slook_migrator LOGIN PASSWORD 'test-owner' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE slook_app LOGIN PASSWORD 'test-reader' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE slook_identity LOGIN PASSWORD 'test-identity' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE slook_auth_test OWNER slook_migrator;
CREATE DATABASE slook_chat_test OWNER slook_migrator;
CREATE DATABASE slook_tools_test OWNER slook_migrator;
CREATE DATABASE slook_channels_test OWNER slook_migrator;
CREATE DATABASE slook_team_test OWNER slook_migrator;
CREATE DATABASE slook_sync_test OWNER slook_migrator;
CREATE DATABASE slook_search_test OWNER slook_migrator;
CREATE DATABASE slook_fresh OWNER slook_migrator;
CREATE DATABASE slook_upgrade OWNER slook_migrator;
\connect slook_upgrade
CREATE EXTENSION vector;
\connect slook_fresh
CREATE EXTENSION vector;
\connect slook_sync_test
CREATE EXTENSION vector;
\connect slook_team_test
CREATE EXTENSION vector;
\connect slook_channels_test
CREATE EXTENSION vector;
\connect slook_tools_test
CREATE EXTENSION vector;
\connect slook_chat_test
CREATE EXTENSION vector;
\connect slook_auth_test
CREATE EXTENSION vector;
\connect slook_search_test
CREATE EXTENSION vector;
