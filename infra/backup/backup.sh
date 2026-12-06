#!/usr/bin/env bash
# Backup lógico criptografado do PostgreSQL (ADR-026, ADR-029, camada 2).
#
#   pg_dump (formato custom) → age (chave pública) → destino
#
# O servidor só conhece a chave PÚBLICA: um backup roubado da VPS ou do R2 não pode ser lido.
# A chave privada fica fora da VPS (cofre de senhas + segredo do GitHub para o teste de restauração).
#
# Variáveis:
#   PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD   conexão (PGUSER=barber_backup: leitura total, ignora RLS)
#   BACKUP_AGE_RECIPIENT   chave pública age (age1...)
#   BACKUP_DEST            pasta local (/backups) ou destino rclone (r2:barber-backups/db)
#   RCLONE_CONFIG_R2_*     configuração do rclone por ambiente, quando o destino é R2
set -euo pipefail

: "${PGDATABASE:?defina PGDATABASE}"
: "${BACKUP_AGE_RECIPIENT:?defina BACKUP_AGE_RECIPIENT (chave pública age)}"
: "${BACKUP_DEST:?defina BACKUP_DEST (pasta ou remoto rclone)}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="${PGDATABASE}-${stamp}.dump.age"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "backup: iniciando ${name}"
# Sem pipefail o erro do pg_dump seria engolido pelo age; com ele, qualquer etapa que falhe aborta.
pg_dump --format=custom --compress=6 --no-password | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" > "$work/$name"

size="$(wc -c < "$work/$name")"
if [ "$size" -lt 1024 ]; then
  echo "backup: arquivo suspeito (${size} bytes), abortando" >&2
  exit 1
fi
sha="$(sha256sum "$work/$name" | cut -d' ' -f1)"
echo "$sha  $name" > "$work/$name.sha256"

case "$BACKUP_DEST" in
  /*|./*)
    mkdir -p "$BACKUP_DEST"
    cp "$work/$name" "$work/$name.sha256" "$BACKUP_DEST/"
    ;;
  *)
    rclone copy --no-traverse "$work" "$BACKUP_DEST" --include "$name" --include "$name.sha256"
    ;;
esac

echo "backup: ok ${name} (${size} bytes, sha256 ${sha})"
