# Imagem do backup (ADR-026/029). Roda na VPS por agendamento (systemd timer ou cron):
#   docker compose run --rm backup
# Contém só o necessário: pg_dump/pg_restore 16, age (criptografia) e rclone (envio ao R2).
FROM postgres:16-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends age rclone ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --chmod=0755 backup.sh restore.sh /usr/local/bin/
USER postgres
WORKDIR /tmp
ENTRYPOINT ["/usr/local/bin/backup.sh"]
