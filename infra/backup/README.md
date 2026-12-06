# Backups do PostgreSQL

| Camada | O que é | Situação |
|---|---|---|
| 1. PITR | WAL-G arquivando o WAL continuamente no R2 (voltar a qualquer minuto) | entra com a produção na VPS (fase de lançamento, ADR-029) |
| 2. Dump diário criptografado | `backup.sh`: `pg_dump` → `age` → R2 | **pronto** (este diretório) |
| 3. Teste de restauração | semanal no GitHub Actions (`.github/workflows/restore-test.yml`) e a cada PR no CI com dados de teste | **pronto** |

## Como funciona a criptografia

O backup é criptografado com a chave **pública** `age` antes de sair do servidor. A chave **privada**
nunca fica na VPS: só no seu gerenciador de senhas e no segredo do GitHub usado pelo teste semanal.
Quem roubar a VPS ou o bucket não consegue ler nenhum backup.

## Configuração (uma vez)

1. **Par de chaves** (no seu computador; `age` existe para Windows, macOS e Linux):
   ```bash
   age-keygen -o barber-backup-key.txt
   ```
   - A linha `# public key: age1...` é o `BACKUP_AGE_RECIPIENT` (pode ficar na VPS).
   - O arquivo inteiro é a chave privada: guarde no gerenciador de senhas e apague o arquivo.
     **Sem ela não há como restaurar.**
2. **Bucket no Cloudflare R2**: crie `barber-backups` (privado). Em *Settings*:
   - regra de ciclo de vida apagando objetos com mais de 35 dias;
   - *Bucket lock* de 30 dias, para que nem um token vazado consiga apagar backups recentes.
3. **Dois tokens R2** (R2 → *Manage API tokens*), cada um restrito a esse bucket:
   - *Object Read & Write* → VPS (envia os backups);
   - *Object Read only* → GitHub (teste semanal).
4. **Papel `barber_backup`** com senha, rodando de novo o script de papéis no servidor:
   `BARBER_BACKUP_PASSWORD=... ./infra/postgres/init/01-roles.sh` (idempotente).
5. **Segredos do GitHub** (Settings → Secrets and variables → Actions): `R2_ACCOUNT_ID`,
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (token só leitura), `R2_BACKUP_BUCKET`,
   `BACKUP_AGE_IDENTITY` (conteúdo da chave privada).

## Versões

`pg_dump`/`pg_restore` precisam ser da **mesma versão principal do servidor (16)**. Ferramentas mais novas gravam parâmetros que o PostgreSQL 16 não reconhece (`transaction_timeout`). Por isso backup, restauração e testes rodam sempre dentro da imagem `infra/backup` (base `postgres:16`).

## Rodar o backup

```bash
docker build -t barber-backup infra/backup
docker run --rm --network <rede do postgres> \
  -e PGHOST=postgres -e PGDATABASE=barber -e PGUSER=barber_backup -e PGPASSWORD=... \
  -e BACKUP_AGE_RECIPIENT=age1... -e BACKUP_DEST=r2:barber-backups/db \
  -e RCLONE_CONFIG_R2_TYPE=s3 -e RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
  -e RCLONE_CONFIG_R2_ACCESS_KEY_ID=... -e RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=... \
  -e RCLONE_CONFIG_R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com \
  -e RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true \
  barber-backup
```

Na VPS isso vira um serviço do `compose.prod.yml` disparado uma vez por dia por um timer do systemd
(fase de lançamento). Se o backup parar, o teste semanal falha (backup com mais de 26 h).

## Restaurar (emergência)

1. Suba um PostgreSQL 16 vazio e crie papéis e banco: `BARBER_DB=barber_novo ./infra/postgres/init/01-roles.sh`.
2. Coloque a chave privada num arquivo temporário (`umask 077`).
3. `PGUSER=postgres RESTORE_DB=barber_novo BACKUP_AGE_IDENTITY_FILE=chave.txt BACKUP_SOURCE=r2:barber-backups/db ./infra/backup/restore.sh`
4. Confira a saída (`barbearias=`, `usuarios=`…), aponte a API para o banco novo e **apague o arquivo da chave**.

## Testar localmente

```bash
PGHOST=localhost PGPASSWORD=postgres BARBER_BACKUP_PASSWORD=backup SOURCE_DB=barber ./infra/backup/test-backup.sh
```
