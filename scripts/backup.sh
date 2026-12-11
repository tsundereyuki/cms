#!/usr/bin/env bash
# Back up the CMS database and media. Run from ~/containers/personal-cms on the server.
#
#   ./backup.sh                 # writes ./backups/<timestamp>/{database.dump,media.tar.gz}
#   KEEP_DAYS=30 ./backup.sh    # also prune backups older than 30 days (default 14)
#
# The database dump uses pg_dump's custom format (compressed, restorable with
# pg_restore) and is taken from the running container, so it is consistent
# without stopping the application.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="backups/${STAMP}"
umask 077
mkdir -p "$DEST"

# shellcheck disable=SC1091
set -a; . ./.env; set +a
DB_USER="${POSTGRES_USER:-cms}"
DB_NAME="${POSTGRES_DB:-cms}"

echo "→ Dumping database ${DB_NAME}"
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" --format=custom --compress=9 --no-owner \
  >"${DEST}/database.dump"

echo "→ Archiving media"
tar -C data -czf "${DEST}/media.tar.gz" media

echo "→ Verifying dump"
docker compose exec -T db pg_restore --list >/dev/null <"${DEST}/database.dump"

( cd "$DEST" && sha256sum database.dump media.tar.gz >SHA256SUMS )
echo "✓ Backup written to ${DEST} ($(du -sh "$DEST" | cut -f1))"

if [ "$KEEP_DAYS" -gt 0 ]; then
  find backups -mindepth 1 -maxdepth 1 -type d -mtime "+${KEEP_DAYS}" -print -exec rm -rf {} +
fi
