#!/usr/bin/env bash
# Sauvegarde de la base PostgreSQL et des fichiers déposés (uploads/).
# À lancer en root (cron quotidien, et automatiquement avant chaque mise à jour).
#
#   sudo bash /opt/infra-apps/deploy/sauvegarde.sh
#
# En cas d'échec, la DSI est prévenue par e-mail (scripts/alerter-sauvegarde.js).
# Restauration : voir docs/DEPLOIEMENT-DEBIAN.md, section « Restaurer ».
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/infra-apps}"
DB_NAME="${DB_NAME:-itinfra_bdd}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/infra-apps}"
RETENTION_JOURS="${RETENTION_JOURS:-14}"
APP_USER="${APP_USER:-infraapps}"

horodatage="$(date +%Y%m%d-%H%M%S)"
etape="préparation du dossier $BACKUP_DIR"

# Toute sortie en erreur : les fichiers incomplets sont retirés, pour ne pas passer
# pour une sauvegarde valable, et la DSI est prévenue. Le code de sortie est conservé.
en_sortie() {
    local code=$?
    [ "$code" -eq 0 ] && return
    echo "❌ Sauvegarde $horodatage en échec (étape : $etape, code $code)" >&2
    rm -f "$BACKUP_DIR"/*-"$horodatage".*
    runuser -u "$APP_USER" -- bash -c 'cd "$1" && node scripts/alerter-sauvegarde.js "$2"' _ \
        "$APP_DIR/backend-Prisma" "Étape : $etape (code $code), le $(date '+%d/%m/%Y à %H:%M')" || true
    exit "$code"
}
trap en_sortie EXIT

install -d -m 700 "$BACKUP_DIR"

# Base : format custom (compressé, restaurable avec pg_restore)
etape="copie de la base $DB_NAME"
runuser -u postgres -- pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/db-$horodatage.dump"

# Documents et pièces jointes
etape="copie des documents (uploads)"
if [ -d "$APP_DIR/backend-Prisma/uploads" ]; then
    tar -czf "$BACKUP_DIR/uploads-$horodatage.tar.gz" -C "$APP_DIR/backend-Prisma" uploads
fi

etape="droits et rotation"
chmod 600 "$BACKUP_DIR"/*-"$horodatage".*

# Rotation
find "$BACKUP_DIR" -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$RETENTION_JOURS" -delete

echo "✅ Sauvegarde $horodatage dans $BACKUP_DIR"
