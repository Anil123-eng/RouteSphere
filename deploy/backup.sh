#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# RouteSphere PostgreSQL backup.
# Usage:
#   ./deploy/backup.sh [output-directory]
# Environment:
#   POSTGRES_USER, POSTGRES_DB, POSTGRES_CONTAINER (default routesphere-postgres)
# ---------------------------------------------------------------------------
set -euo pipefail

OUT_DIR="${1:-./backups}"
CONTAINER="${POSTGRES_CONTAINER:-routesphere-postgres}"
DB="${POSTGRES_DB:-routesphere}"
USER="${POSTGRES_USER:-routesphere}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="${OUT_DIR}/routesphere-${STAMP}.sql.gz"

mkdir -p "${OUT_DIR}"

echo "Backing up ${DB} from ${CONTAINER} -> ${FILE}"
docker exec "${CONTAINER}" pg_dump -U "${USER}" --no-owner --clean --if-exists "${DB}" \
  | gzip -9 > "${FILE}"

# Keep the last 14 daily backups.
ls -1t "${OUT_DIR}"/routesphere-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f

echo "Backup complete: ${FILE}"
echo "Restore with: gunzip -c ${FILE} | docker exec -i ${CONTAINER} psql -U ${USER} -d ${DB}"
