#!/usr/bin/env bash
# Sauvegarde de la base PostgreSQL et des fichiers déposés (uploads/).
# À lancer en root (cron quotidien, et automatiquement avant chaque mise à jour).
#
#   sudo bash /opt/infra-apps/deploy/sauvegarde.sh
#
# Restauration : voir docs/DEPLOIEMENT-DEBIAN.md, section « Restaurer ».
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/infra-apps}"
DB_NAME="${DB_NAME:-itinfra_bdd}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/infra-apps}"
RETENTION_JOURS="${RETENTION_JOURS:-14}"

horodatage="$(date +%Y%m%d-%H%M%S)"
install -d -m 700 "$BACKUP_DIR"

# Base : format custom (compressé, restaurable avec pg_restore)
runuser -u postgres -- pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/db-$horodatage.dump"

# Documents et pièces jointes
if [ -d "$APP_DIR/backend-Prisma/uploads" ]; then
    tar -czf "$BACKUP_DIR/uploads-$horodatage.tar.gz" -C "$APP_DIR/backend-Prisma" uploads
fi

chmod 600 "$BACKUP_DIR"/*-"$horodatage".*

# Rotation
find "$BACKUP_DIR" -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$RETENTION_JOURS" -delete

echo "✅ Sauvegarde $horodatage dans $BACKUP_DIR"
