-- Runs once, when the local Docker volume is first created.
-- Production roles are created in the Neon console (milestone 8) with real passwords.
CREATE ROLE jobs_rw LOGIN PASSWORD 'jobs_rw_dev' CREATEDB;
CREATE ROLE web_ro  LOGIN PASSWORD 'web_ro_dev';
CREATE ROLE web_app LOGIN PASSWORD 'web_app_dev'; -- accounts only (SPEC §5.6)
ALTER DATABASE tickerday OWNER TO jobs_rw;
\connect tickerday
ALTER SCHEMA public OWNER TO jobs_rw;
