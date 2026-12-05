#!/usr/bin/env bash
#
# PostgreSQL backup for medical-aesthetics-backend.
#
# Reads DATABASE_* from the environment (or a .env file passed as $1) and writes a
# compressed, timestamped dump into ./backups. Run this BEFORE pausing the system
# (e.g. ~4 hours ahead) so a clean restore point exists.
#
# Usage:
#   ./scripts/backup-db.sh            # uses current environment
#   ./scripts/backup-db.sh .env       # load vars from a specific env file
#
# Restore later with:
#   gunzip -c backups/<file>.sql.gz | psql -h HOST -U USER -d DBNAME
#
set -euo pipefail

# Optionally load an env file (simple KEY=VALUE lines).
if [[ "${1:-}" != "" && -f "$1" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$1"
  set +a
fi

HOST="${DATABASE_HOST:-localhost}"
PORT="${DATABASE_PORT:-5432}"
USER="${DATABASE_USERNAME:-postgres}"
DB="${DATABASE_NAME:-medical_aesthetics}"

OUT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/backups"
mkdir -p "$OUT_DIR"

STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT_FILE="$OUT_DIR/${DB}_${STAMP}.sql.gz"

echo "Backing up '$DB' on $HOST:$PORT as '$USER' -> $OUT_FILE"

# Password comes from DATABASE_PASSWORD (or an existing PGPASSWORD / ~/.pgpass).
export PGPASSWORD="${DATABASE_PASSWORD:-${PGPASSWORD:-}}"

pg_dump \
  --host="$HOST" \
  --port="$PORT" \
  --username="$USER" \
  --no-owner \
  --no-privileges \
  --format=plain \
  "$DB" | gzip -9 > "$OUT_FILE"

SIZE="$(du -h "$OUT_FILE" | cut -f1)"
echo "Done. Backup size: $SIZE"
echo "$OUT_FILE"
