#!/usr/bin/env bash
# Déploie (ou met à jour) infra-apps sur le serveur Debian.
# À lancer en root. Deux modes :
#
#   sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh
#       récupère la branche master depuis le dépôt Git (git pull)
#
#   sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh /tmp/infra-apps-release.tar.gz
#       déploie une archive créée par deploy/package.sh
#
# Étapes : sauvegarde, code, dépendances, migrations Prisma, build du frontend,
# publication des fichiers statiques, redémarrage de l'API, contrôle de santé.
# backend-Prisma/.env, frontend/.env.production et uploads/ ne sont jamais touchés.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/infra-apps}"
WEB_DIR="${WEB_DIR:-/var/www/infra-apps}"
APP_USER="${APP_USER:-infraapps}"
SERVICE="${SERVICE:-infra-apps-api}"
BRANCHE="${BRANCHE:-master}"
ARCHIVE="${1:-}"

# HOME du compte applicatif : clé de déploiement SSH (git) et cache npm
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
en_app() { (cd / && runuser -u "$APP_USER" -- env HOME="$APP_HOME" bash -c "$1"); }
etape() { echo; echo "▶ $1"; }

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root (sudo)."; exit 1; }
[ -f "$APP_DIR/backend-Prisma/.env" ] || { echo "❌ $APP_DIR/backend-Prisma/.env manquant (voir le guide)."; exit 1; }
[ -f "$APP_DIR/frontend/.env.production" ] || { echo "❌ $APP_DIR/frontend/.env.production manquant (voir le guide)."; exit 1; }

etape "Sauvegarde avant mise à jour"
bash "$APP_DIR/deploy/sauvegarde.sh"

etape "Récupération du code"
if [ -n "$ARCHIVE" ]; then
    tar -xzf "$ARCHIVE" -C "$APP_DIR"
    chown -R "$APP_USER:$APP_USER" "$APP_DIR"
else
    en_app "cd '$APP_DIR' && git fetch origin '$BRANCHE' && git checkout '$BRANCHE' && git pull --ff-only origin '$BRANCHE'"
fi

etape "Backend : dépendances (prisma generate inclus) et migrations"
# npm ci complet : la CLI prisma (devDependency) sert à generate et migrate deploy
en_app "cd '$APP_DIR/backend-Prisma' && npm ci --no-audit --no-fund && npx prisma migrate deploy"

etape "Frontend : dépendances et build"
en_app "cd '$APP_DIR/frontend' && npm ci --no-audit --no-fund && npm run build"

etape "Publication des fichiers statiques dans $WEB_DIR"
install -d -m 755 "$WEB_DIR"
rsync -a --delete "$APP_DIR/frontend/build/" "$WEB_DIR/"
chown -R root:root "$WEB_DIR"
chmod -R a+rX "$WEB_DIR"

etape "Redémarrage de l'API"
systemctl restart "$SERVICE"

etape "Contrôle de santé"
for _ in $(seq 1 20); do
    if curl -fsS http://127.0.0.1:4000/api/health >/dev/null 2>&1; then
        echo "✅ API en ligne. Version déployée : $(en_app "cd '$APP_DIR' && git rev-parse --short HEAD 2>/dev/null" || echo archive)"
        exit 0
    fi
    sleep 1
done
echo "❌ L'API ou la base de données ne répond pas. Journaux : journalctl -u $SERVICE -n 50 --no-pager"
exit 1
