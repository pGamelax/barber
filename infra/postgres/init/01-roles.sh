#!/usr/bin/env bash
# Cria o banco e os papéis do projeto (DATABASE.md §2). Idempotente. Roda como superusuário:
#   - no container oficial do PostgreSQL (docker-entrypoint-initdb.d), ou
#   - manualmente: PGHOST=... PGUSER=postgres ./01-roles.sh
# Senhas vêm do ambiente; nunca ficam no repositório.
set -euo pipefail

: "${BARBER_DB:=barber}"
: "${BARBER_MIGRATOR_PASSWORD:?defina BARBER_MIGRATOR_PASSWORD}"
: "${BARBER_APP_PASSWORD:?defina BARBER_APP_PASSWORD}"
: "${BARBER_WORKER_PASSWORD:?defina BARBER_WORKER_PASSWORD}"
: "${BARBER_BACKUP_PASSWORD:=}"

psql -v ON_ERROR_STOP=1 --dbname "${POSTGRES_DB:-postgres}" \
  -v db="$BARBER_DB" \
  -v migrator_pw="$BARBER_MIGRATOR_PASSWORD" \
  -v app_pw="$BARBER_APP_PASSWORD" \
  -v worker_pw="$BARBER_WORKER_PASSWORD" \
  -v backup_pw="$BARBER_BACKUP_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE barber_migrator LOGIN PASSWORD %L NOSUPERUSER NOCREATEROLE NOBYPASSRLS', :'migrator_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'barber_migrator') \gexec
SELECT format('CREATE ROLE barber_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS', :'app_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'barber_app') \gexec
SELECT format('CREATE ROLE barber_worker LOGIN PASSWORD %L NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS', :'worker_pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'barber_worker') \gexec
-- Backup (pg_dump): só leitura de tudo, ignorando RLS. Sem senha definida, fica NOLOGIN.
SELECT format('CREATE ROLE barber_backup %s NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS',
              CASE WHEN :'backup_pw' = '' THEN 'NOLOGIN' ELSE format('LOGIN PASSWORD %L', :'backup_pw') END)
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'barber_backup') \gexec
GRANT pg_read_all_data TO barber_backup;
-- Dono das funções SECURITY DEFINER usadas pelas policies RLS. Não faz login.
SELECT 'CREATE ROLE barber_definer NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB BYPASSRLS'
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'barber_definer') \gexec
-- O migrator precisa poder transferir funções para barber_definer (ALTER ... OWNER TO).
GRANT barber_definer TO barber_migrator;

SELECT format('CREATE DATABASE %I OWNER barber_migrator', :'db')
  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db') \gexec
\connect :"db"
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO barber_app, barber_worker, barber_backup;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO barber_migrator;
SQL
