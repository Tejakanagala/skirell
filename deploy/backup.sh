#!/usr/bin/env bash
# Daily SQLite + uploads backup. Run from the repo dir via cron:
#   0 3 * * * cd /opt/skirell && ./deploy/backup.sh >> /var/log/skirell-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=backups/$(date +%F)
mkdir -p "$OUT"
# consistent online copy (WAL-safe)
docker compose exec -T app node --disable-warning=ExperimentalWarning -e \
  "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/app/data/skirell.db');d.exec(\"VACUUM INTO '/app/data/backup.tmp.db'\")"
mv data/backup.tmp.db "$OUT/skirell.db"
tar -czf "$OUT/uploads.tgz" -C data uploads 2>/dev/null || true
find backups -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
echo "backup ok: $OUT"
