#!/usr/bin/env bash
# Crée infra-apps-release.tar.gz à la racine du dépôt, à partir du dernier
# commit (HEAD) : seuls les fichiers versionnés, sans node_modules, .env,
# uploads ni build. À utiliser quand le serveur n'a pas accès au dépôt GitHub.
#
# Usage (Git Bash sous Windows ou Linux) : bash deploy/package.sh
# Puis : scp infra-apps-release.tar.gz admin@serveur:/tmp/
#        ssh admin@serveur 'sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh /tmp/infra-apps-release.tar.gz'
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if [ -n "$(git status --porcelain)" ]; then
    echo "⚠️  Modifications non commitées : elles ne seront PAS dans l'archive (seul HEAD est empaqueté)."
fi

git archive --format=tar.gz -o infra-apps-release.tar.gz HEAD
echo "✅ infra-apps-release.tar.gz créé (commit $(git rev-parse --short HEAD))"
