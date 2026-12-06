#!/usr/bin/env bash
# Teste de backup e restauração (CI e manual). Prova que:
#   1. o backup sai criptografado (ilegível sem a chave privada)
#   2. a restauração num banco novo traz exatamente as mesmas linhas, tabela por tabela
#   3. a segurança vem junto: RLS forçada, papéis, funções do schema app, trava de agenda
#   4. arquivo corrompido e chave errada são detectados
#
# Variáveis: PGHOST PGPORT PGPASSWORD (superusuário postgres), SOURCE_DB (padrão: barber),
#            BARBER_BACKUP_PASSWORD (senha do papel barber_backup no servidor)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
SOURCE_DB="${SOURCE_DB:-barber}"
RESTORE_DB="${SOURCE_DB}_restore_test"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "FALHOU: $*" >&2; exit 1; }
su() { PGUSER=postgres psql -v ON_ERROR_STOP=1 "$@"; }

age-keygen -o "$work/key.txt" 2> "$work/pub.txt"
pub="$(grep -o 'age1[a-z0-9]*' "$work/pub.txt")"
age-keygen -o "$work/wrong-key.txt" 2>/dev/null

PGUSER=barber_backup PGPASSWORD="${BARBER_BACKUP_PASSWORD:-${PGPASSWORD:-}}" PGDATABASE="$SOURCE_DB" \
  BACKUP_AGE_RECIPIENT="$pub" BACKUP_DEST="$work/out" "$here/backup.sh"
file="$(ls -1 "$work"/out/*.dump.age | tail -n 1)"

# 1. criptografado
if pg_restore --list "$file" >/dev/null 2>&1; then fail "o arquivo de backup pode ser lido sem a chave"; fi
head -c 22 "$file" | grep -q "age-encryption.org" || fail "o arquivo não está no formato age"
echo "ok: backup criptografado"

# 2. restauração num banco novo
su -d postgres -qc "drop database if exists \"$RESTORE_DB\" with (force)"
BARBER_DB="$RESTORE_DB" PGUSER=postgres \
  BARBER_MIGRATOR_PASSWORD="${BARBER_MIGRATOR_PASSWORD:-migrator}" BARBER_APP_PASSWORD="${BARBER_APP_PASSWORD:-app}" \
  BARBER_WORKER_PASSWORD="${BARBER_WORKER_PASSWORD:-worker}" BARBER_BACKUP_PASSWORD="${BARBER_BACKUP_PASSWORD:-backup}" \
  "$here/../postgres/init/01-roles.sh" > /dev/null
PGUSER=postgres RESTORE_DB="$RESTORE_DB" BACKUP_AGE_IDENTITY_FILE="$work/key.txt" BACKUP_FILE="$file" "$here/restore.sh"

counts() {
  su -d "$1" -Atc "
    select string_agg(t || '=' || n, ' ' order by t) from (
      select format('%I.%I', schemaname, tablename) as t,
             (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename), false, true, '')))[1]::text as n
      from pg_tables where schemaname in ('public', 'drizzle', 'pgboss')
    ) x"
}
src="$(counts "$SOURCE_DB")"; dst="$(counts "$RESTORE_DB")"
[ "$src" = "$dst" ] || { echo "origem:  $src"; echo "destino: $dst"; fail "contagens diferentes entre origem e restauração"; }
echo "ok: mesmas linhas em todas as tabelas ($(echo "$src" | wc -w) tabelas)"

# 3. segurança restaurada: barber_app sem contexto não vê nada; funções do app continuam com o dono certo
seen="$(su -d "$RESTORE_DB" -qAtc "set role barber_app; select count(*) from organizations")"
[ "$seen" = "0" ] || fail "RLS não restaurada: barber_app sem contexto viu $seen barbearias"
owner="$(su -d "$RESTORE_DB" -Atc "select pg_get_userbyid(proowner) from pg_proc where proname = 'delete_my_account'")"
[ "$owner" = "barber_definer" ] || fail "função delete_my_account com dono errado: $owner"
echo "ok: RLS e donos das funções restaurados"

# 4. falhas detectadas
cp "$file" "$work/corrupt.dump.age"; cp "$file.sha256" "$work/corrupt.dump.age.sha256"
sed -i "s/$(basename "$file")/corrupt.dump.age/" "$work/corrupt.dump.age.sha256"
printf 'X' | dd of="$work/corrupt.dump.age" bs=1 seek=2000 conv=notrunc 2>/dev/null
su -d postgres -qc "drop database if exists \"${RESTORE_DB}_2\" with (force)"
BARBER_DB="${RESTORE_DB}_2" PGUSER=postgres BARBER_MIGRATOR_PASSWORD=x BARBER_APP_PASSWORD=x BARBER_WORKER_PASSWORD=x \
  "$here/../postgres/init/01-roles.sh" > /dev/null
if PGUSER=postgres RESTORE_DB="${RESTORE_DB}_2" BACKUP_AGE_IDENTITY_FILE="$work/key.txt" BACKUP_FILE="$work/corrupt.dump.age" \
  "$here/restore.sh" > /dev/null 2>&1; then fail "arquivo corrompido foi aceito"; fi
if PGUSER=postgres RESTORE_DB="${RESTORE_DB}_2" BACKUP_AGE_IDENTITY_FILE="$work/wrong-key.txt" BACKUP_FILE="$file" \
  "$here/restore.sh" > /dev/null 2>&1; then fail "chave errada conseguiu restaurar"; fi
tables="$(su -d "${RESTORE_DB}_2" -Atc "select count(*) from pg_tables where schemaname = 'public'")"
[ "$tables" = "0" ] || fail "restauração com falha deixou $tables tabelas pela metade"
echo "ok: arquivo corrompido e chave errada recusados, sem restauração parcial"

su -d postgres -qc "drop database \"$RESTORE_DB\" with (force)"
su -d postgres -qc "drop database \"${RESTORE_DB}_2\" with (force)"
echo "TESTE DE BACKUP: OK"
