#!/usr/bin/env bash
# Consistent online backup of the SQLite database, gzipped, 14 kept.
# Copy the backups directory off the server too (rsync, restic, a bucket).
set -euo pipefail
DB="${GLYPHSIG_DB:-/var/lib/glyphsig/registry.db}"
OUT="${GLYPHSIG_BACKUP_DIR:-/var/lib/glyphsig/backups}"
KEEP="${GLYPHSIG_BACKUP_KEEP:-14}"
[ -f "$DB" ] || { echo "no database at $DB yet"; exit 0; }
mkdir -p "$OUT"
F="$OUT/registry-$(date +%Y%m%d-%H%M%S).db"
sqlite3 "$DB" ".backup '$F'"
sqlite3 "$F" "PRAGMA integrity_check" | grep -qx ok || { echo "backup failed integrity check" >&2; rm -f "$F"; exit 1; }
gzip -9 "$F"
ls -1t "$OUT"/registry-*.db.gz | tail -n +"$((KEEP + 1))" | xargs -r rm -f
echo "backup: $F.gz"
