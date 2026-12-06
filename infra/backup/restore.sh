#!/usr/bin/env bash
# Restaura um backup criptografado num banco VAZIO e confere o resultado (ADR-026).
#
# Pré-requisito: papéis e banco de destino criados com infra/postgres/init/01-roles.sh
# (BARBER_DB=<banco de destino>). pg_dump não inclui papéis, e as tabelas/funções pertencem a eles.
#
# Variáveis:
#   PGHOST PGPORT PGUSER PGPASSWORD    conexão de superusuário do servidor de destino
#   RESTORE_DB                         banco de destino (precisa estar vazio)
#   BACKUP_AGE_IDENTITY_FILE           arquivo com a chave PRIVADA age
#   BACKUP_FILE                        arquivo .dump.age; se vazio, usa o mais recente de BACKUP_SOURCE
#   BACKUP_SOURCE                      pasta ou remoto rclone onde estão os backups
set -euo pipefail

: "${RESTORE_DB:?defina RESTORE_DB}"
: "${BACKUP_AGE_IDENTITY_FILE:?defina BACKUP_AGE_IDENTITY_FILE}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if [ -z "${BACKUP_FILE:-}" ]; then
  : "${BACKUP_SOURCE:?defina BACKUP_FILE ou BACKUP_SOURCE}"
  case "$BACKUP_SOURCE" in
    /*|./*)
      latest="$(ls -1 "$BACKUP_SOURCE"/*.dump.age | sort | tail -n 1)"
      cp "$latest" "$latest.sha256" "$work/"
      ;;
    *)
      latest="$(rclone lsf "$BACKUP_SOURCE" --include '*.dump.age' | sort | tail -n 1)"
      [ -n "$latest" ] || { echo "restore: nenhum backup em $BACKUP_SOURCE" >&2; exit 1; }
      rclone copy "$BACKUP_SOURCE" "$work" --include "$latest" --include "$latest.sha256"
      ;;
  esac
  BACKUP_FILE="$work/$(basename "$latest")"
fi

echo "restore: usando $(basename "$BACKUP_FILE")"
if [ -f "$BACKUP_FILE.sha256" ]; then
  (cd "$(dirname "$BACKUP_FILE")" && sha256sum --check --status "$(basename "$BACKUP_FILE").sha256") \
    || { echo "restore: checksum não confere, arquivo corrompido" >&2; exit 1; }
  echo "restore: checksum ok"
fi

tables_before="$(psql -d "$RESTORE_DB" -Atc "select count(*) from pg_tables where schemaname = 'public'")"
if [ "$tables_before" != "0" ]; then
  echo "restore: o banco $RESTORE_DB não está vazio ($tables_before tabelas). Use um banco novo." >&2
  exit 1
fi

age --decrypt --identity "$BACKUP_AGE_IDENTITY_FILE" "$BACKUP_FILE" \
  | pg_restore --dbname "$RESTORE_DB" --exit-on-error --single-transaction

echo "restore: conferindo"
psql -d "$RESTORE_DB" -v ON_ERROR_STOP=1 -Atc "
  select 'tabelas=' || count(*) from pg_tables where schemaname = 'public';
  select 'migrations=' || count(*) from drizzle.__drizzle_migrations;
  select 'rls_forcada=' || count(*) from pg_class where relforcerowsecurity and relnamespace = 'public'::regnamespace;
  select 'trava_agenda=' || count(*) from pg_constraint where conname = 'appointments_no_overlap';
  select 'fila=' || count(*) from pgboss.queue;
  select 'barbearias=' || count(*) from public.organizations;
  select 'usuarios=' || count(*) from public.users;
  select 'agendamentos=' || count(*) from public.appointments;
"
echo "restore: ok"
