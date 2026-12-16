# Mise en production d'infra-apps sur un serveur Debian avec un nom de domaine

Ce guide installe l'application sur un serveur Debian 12 (Bookworm) ou 13 (Trixie) et la sert en HTTPS sur votre domaine, avec **Apache 2.4** et **PostgreSQL**.
Dans tout le guide, remplacez :

| Valeur d'exemple | À remplacer par |
| --- | --- |
| `infra.example.com` | votre domaine (ou sous-domaine) |
| `203.0.113.10` | l'adresse IP publique du serveur |
| `admin` | votre compte SSH sur le serveur (avec `sudo`) |

---

## 1. Ce qu'il faut savoir sur l'application

| Élément | Détail |
| --- | --- |
| Frontend | React 19 + Vite 8 (`frontend/`). Le build produit des fichiers statiques dans `frontend/build/`. |
| Backend | Node.js + Express 4 (`backend-Prisma/`), point d'entrée `server.js`, port 4000. Toutes les routes sont sous `/api`. |
| Base de données | PostgreSQL via Prisma 6. Le schéma est créé par les migrations de `backend-Prisma/prisma/migrations/`. |
| Fichiers | Documents et pièces jointes stockés dans `backend-Prisma/uploads/` (jamais servis en direct, seulement par l'API authentifiée). |
| Tâches planifiées | Les rapports e-mail quotidien, hebdomadaire et mensuel tournent **dans le processus de l'API** (node-cron). |
| E-mail | Envoi par SMTP IONOS (`smtp.ionos.fr`, port 465). L'expéditeur et son mot de passe se règlent dans l'application (page Configuration E-mail). |
| Authentification | Cookie `token` httpOnly, `Secure` en production : **HTTPS obligatoire**, sinon la connexion échoue. |

### Architecture retenue : un seul domaine

```
Navigateur ──HTTPS──> Apache (infra.example.com)
                        ├─ /        -> /var/www/infra-apps   (build du frontend)
                        └─ /api/... -> http://127.0.0.1:4000 (API Node, service systemd)
                                         └─ PostgreSQL (local, port 5432 non exposé)
```

Le frontend et l'API partagent le domaine : un seul certificat, pas de problème de cookie tiers, l'API n'est pas exposée directement sur Internet.

### Contraintes à respecter

- **Une seule instance de l'API.** Les robots d'envoi et les limites de tentatives de connexion sont en mémoire. Deux instances (PM2 en mode cluster, deux serveurs) enverraient chaque rapport en double.
- **Node.js 22.12 ou plus récent.** Le build du frontend (Vite 8, Vitest 5) l'exige. Debian fournit une version trop ancienne : on installe Node 22 depuis NodeSource.
- **`npm ci` complet sur le serveur** (sans `--omit=dev`). Prisma (`prisma generate`, `prisma migrate deploy`) et Vite sont des dépendances de développement. Ne copiez pas un `node_modules` venu de Windows : le moteur Prisma est propre à chaque système.
- **La clé `PASS_MAIL_ENCRYPTION_KEY` ne doit jamais changer** une fois des comptes créés : elle chiffre les mots de passe SMTP, ceux des boîtes mail et ceux des PC. La perdre rend ces données illisibles. Sauvegardez-la hors du serveur.
- **Accès Internet sortant** pendant l'installation : `registry.npmjs.org`, `cdn.sheetjs.com` (paquet `xlsx`), `binaries.prisma.sh` (moteur Prisma), `deb.nodesource.com`. En fonctionnement : `smtp.ionos.fr:465`.

### Fichiers fournis dans le dépôt

| Fichier | Rôle |
| --- | --- |
| [deploy/apache-infra-apps.conf](../deploy/apache-infra-apps.conf) | Site Apache (fichiers statiques + proxy `/api`) |
| [deploy/infra-apps-api.service](../deploy/infra-apps-api.service) | Service systemd de l'API |
| [deploy/mettre-a-jour.sh](../deploy/mettre-a-jour.sh) | Déploiement et mises à jour (sauvegarde, migrations, build, redémarrage) |
| [deploy/sauvegarde.sh](../deploy/sauvegarde.sh) | Sauvegarde de la base et de `uploads/` avec rotation |
| [deploy/package.sh](../deploy/package.sh) | Archive du code à envoyer au serveur s'il n'a pas accès à GitHub |
| [backend-Prisma/scripts/creer-admin.js](../backend-Prisma/scripts/creer-admin.js) | Création du premier compte administrateur |

---

## 2. Prérequis

**Serveur**

- Debian 12 ou 13, accès SSH avec un compte `sudo`.
- 2 Go de RAM minimum (le build Vite est gourmand ; sur 1 Go, ajoutez un swap, voir § 3.2), 2 vCPU, 20 Go de disque plus la place des documents.
- Ports 80 et 443 ouverts vers le serveur. Vérifiez auprès de l'hébergeur que le port **465 sortant** n'est pas bloqué (certains bloquent le SMTP par défaut).

**Nom de domaine**

Chez votre registraire (ou dans votre DNS), créez :

| Type | Nom | Valeur | TTL |
| --- | --- | --- | --- |
| A | `infra` (ou `@` pour le domaine nu) | `203.0.113.10` | 3600 |
| AAAA | `infra` | adresse IPv6 du serveur (seulement si le serveur en a une) | 3600 |

Contrôle, depuis votre poste :

```bash
nslookup infra.example.com
```

La réponse doit être l'IP du serveur avant de demander le certificat HTTPS (§ 7).

---

## 3. Préparer le serveur

Connectez-vous : `ssh admin@203.0.113.10`.

### 3.1 Mises à jour, outils et fuseau horaire

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y curl git rsync ca-certificates gnupg ufw unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades     # mises à jour de sécurité automatiques
sudo timedatectl set-timezone Indian/Antananarivo   # facultatif : l'API impose déjà ce fuseau (CRON_TIMEZONE)
```

### 3.2 Swap (seulement si le serveur a moins de 2 Go de RAM)

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### 3.3 Pare-feu

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

PostgreSQL (5432) et l'API (4000) restent fermés : ils n'écoutent que sur `127.0.0.1`.

### 3.4 Sécuriser SSH (recommandé)

Après avoir vérifié que la connexion par clé fonctionne, dans `/etc/ssh/sshd_config` :

```
PermitRootLogin no
PasswordAuthentication no
```

puis `sudo systemctl restart ssh`. Optionnel : `sudo apt install -y fail2ban`.

---

## 4. Installer les composants

### 4.1 Node.js 22 (NodeSource)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
sudo bash /tmp/nodesource_setup.sh
sudo apt install -y nodejs
node -v    # v22.12 ou plus
npm -v
```

### 4.2 PostgreSQL

```bash
sudo apt install -y postgresql
sudo systemctl enable --now postgresql
```

Debian installe PostgreSQL 15 (Debian 12) ou 17 (Debian 13) ; les deux conviennent.

Créez l'utilisateur et la base. Générez d'abord un mot de passe sans caractère spécial (il ira dans une URL) :

```bash
openssl rand -hex 24          # copiez le résultat : MOT_DE_PASSE_BDD
sudo -u postgres psql
```

```sql
CREATE ROLE itinfra WITH LOGIN PASSWORD 'MOT_DE_PASSE_BDD';
CREATE DATABASE itinfra_bdd OWNER itinfra ENCODING 'UTF8' TEMPLATE template0;
\q
```

L'utilisateur `itinfra` est propriétaire de la base : il peut créer les tables lors des migrations, et rien d'autre sur le serveur.

### 4.3 Apache et Certbot

```bash
sudo apt install -y apache2 certbot python3-certbot-apache
sudo a2enmod proxy proxy_http headers deflate ssl
sudo systemctl restart apache2
```

Si le serveur n'héberge aucun autre site, désactivez la page par défaut : `sudo a2dissite 000-default`. S'il en héberge d'autres, n'y touchez pas : infra-apps est un site (VirtualHost) séparé, choisi d'après le nom de domaine.

Nginx ne doit pas tourner en même temps : les deux utilisent les ports 80 et 443. S'il est installé : `sudo systemctl disable --now nginx`.

---

## 5. Récupérer le code

L'application tourne sous un compte système dédié `infraapps`, sans shell ni droits d'administration. Son dossier personnel est `/var/lib/infraapps` ; le code est dans `/opt/infra-apps`.

### Option A : depuis GitHub (recommandé, mises à jour en une commande)

Le dépôt `CPA-DSI/infra-apps` étant privé, le serveur utilise une **clé de déploiement en lecture seule** :

```bash
sudo adduser --system --group --home /var/lib/infraapps --shell /usr/sbin/nologin infraapps
sudo -u infraapps mkdir -p /var/lib/infraapps/.ssh
sudo -u infraapps ssh-keygen -t ed25519 -N "" -C "deploy@infra.example.com" -f /var/lib/infraapps/.ssh/id_ed25519
sudo cat /var/lib/infraapps/.ssh/id_ed25519.pub      # -> Deploy key GitHub
sudo install -d -o infraapps -g infraapps /opt/infra-apps
sudo -u infraapps -H git clone git@github.com:CPA-DSI/infra-apps.git /opt/infra-apps
```

Sur GitHub, avant le `git clone` : dépôt › **Settings › Deploy keys › Add deploy key**, collez la clé affichée, laissez « Allow write access » décoché. Acceptez l'empreinte de github.com à la première connexion.

### Option B : par archive (serveur sans accès à GitHub)

Sur votre poste Windows, dans Git Bash, à la racine du dépôt :

```bash
bash deploy/package.sh
scp infra-apps-release.tar.gz admin@203.0.113.10:/tmp/
```

Sur le serveur :

```bash
sudo adduser --system --group --home /var/lib/infraapps --shell /usr/sbin/nologin infraapps
sudo install -d -o infraapps -g infraapps /opt/infra-apps
sudo tar -xzf /tmp/infra-apps-release.tar.gz -C /opt/infra-apps
sudo chown -R infraapps:infraapps /opt/infra-apps
```

L'archive ne contient que les fichiers commités (`HEAD`) : commitez avant de la créer.

---

## 6. Configurer l'application

### 6.1 Secrets

Générez deux secrets et **conservez-les dans votre gestionnaire de mots de passe** (en plus du serveur) :

```bash
openssl rand -hex 48    # JWT_SECRET
openssl rand -hex 32    # PASS_MAIL_ENCRYPTION_KEY (exactement 64 caractères hexadécimaux)
```

> Si vous reprenez une base existante (§ 10), reprenez **la même** `PASS_MAIL_ENCRYPTION_KEY` que l'environnement d'origine.

### 6.2 Fichier `.env` du backend

```bash
sudo -u infraapps nano /opt/infra-apps/backend-Prisma/.env
```

```ini
DATABASE_URL="postgresql://itinfra:MOT_DE_PASSE_BDD@localhost:5432/itinfra_bdd?schema=public"
JWT_SECRET="valeur générée (96 caractères)"
PASS_MAIL_ENCRYPTION_KEY="valeur générée (64 caractères)"
PORT=4000
HOST=127.0.0.1
NODE_ENV=production

# Origine exacte du site : https, sans / final. Plusieurs origines : séparées par des virgules.
CORS_ORIGIN="https://infra.example.com"
# Base des liens dans les e-mails (mot de passe oublié, tickets, alertes)
APP_URL="https://infra.example.com"
# Nouveaux tickets et alertes : par défaut tous les comptes IT_ADMIN actifs
# ALERTES_EMAILS="support@example.com"

# Apache est l'unique proxy devant l'API
TRUST_PROXY=1

CRON_TIMEZONE="Indian/Antananarivo"
```

```bash
sudo chmod 600 /opt/infra-apps/backend-Prisma/.env
```

Pourquoi ces valeurs :

- `CORS_ORIGIN` sert aussi à la protection CSRF : toute requête d'écriture dont l'en-tête `Origin` ne correspond pas exactement est refusée (403 « origine non autorisée »). Si le site répond aussi sur `www.`, ajoutez-le : `"https://infra.example.com,https://www.infra.example.com"`.
- `TRUST_PROXY=1` permet à l'API de lire la vraie IP du visiteur transmise par Apache. Sans cela, tous les utilisateurs partagent le même compteur de tentatives de connexion et se bloquent mutuellement. Ne le mettez pas si l'API n'est pas derrière Apache.
- `NODE_ENV=production` rend le cookie de session `Secure`.

### 6.3 Fichier `.env.production` du frontend

L'URL de l'API est **intégrée au build** : elle doit être définie avant `npm run build`.

```bash
echo 'REACT_APP_API_URL=https://infra.example.com' | sudo -u infraapps tee /opt/infra-apps/frontend/.env.production
```

Pas de `/` final, pas de `/api` (le code ajoute `/api/...`). Ne mettez jamais de secret dans ce fichier : son contenu est lisible dans le navigateur.

---

## 7. Premier déploiement

### 7.1 Service systemd de l'API

```bash
sudo cp /opt/infra-apps/deploy/infra-apps-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable infra-apps-api
```

(Le script du § 7.3 le démarre.)

### 7.2 Site Apache

```bash
sudo install -d -m 755 /var/www/infra-apps
sudo cp /opt/infra-apps/deploy/apache-infra-apps.conf /etc/apache2/sites-available/infra-apps.conf
sudo sed -i 's/infra.example.com/VOTRE-DOMAINE/g' /etc/apache2/sites-available/infra-apps.conf
sudo a2ensite infra-apps
sudo apache2ctl configtest && sudo systemctl reload apache2
```

`configtest` doit répondre `Syntax OK`. « Invalid command » signifie qu'un module manque (§ 4.3).

### 7.3 Installation, migrations, build et démarrage

```bash
sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh
# Option B (archive) : sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh /tmp/infra-apps-release.tar.gz
```

Le script enchaîne : sauvegarde (vide la première fois), récupération du code, `npm ci` + `prisma generate`, `prisma migrate deploy` (création de toutes les tables), `npm ci` + build du frontend, copie dans `/var/www/infra-apps`, redémarrage de l'API et contrôle de santé. Il doit finir par `✅ API en ligne`.

### 7.4 HTTPS (Let's Encrypt)

```bash
sudo certbot --apache -d infra.example.com --redirect -m dsi@votre-domaine.fr --agree-tos --no-eff-email
sudo certbot renew --dry-run     # vérifie le renouvellement automatique (timer systemd)
```

Certbot ajoute la redirection `http -> https` dans `infra-apps.conf` et copie le site dans un second fichier, `/etc/apache2/sites-available/infra-apps-le-ssl.conf` (port 443). C'est ce second fichier qui sert désormais l'application : **toute modification ultérieure de la configuration est à y faire**, suivie de `sudo apache2ctl configtest && sudo systemctl reload apache2`.

Une fois HTTPS validé, vous pouvez y ajouter, dans le bloc `<VirtualHost *:443>` :

```apache
Header always set Strict-Transport-Security "max-age=31536000"
```

### 7.5 Premier compte administrateur

La base est vide : créez le compte de la DSI (`IT_ADMIN`, matricule 1).

**Avec un mot de passe choisi** (saisi masqué, jamais écrit dans l'historique ni dans un fichier) :

```bash
cd /opt/infra-apps/backend-Prisma
read -rsp 'Mot de passe de connexion : ' ADMIN_PASSWORD; echo
read -rsp 'Mot de passe de la boîte mail (Entrée si aucun) : ' ADMIN_PASS_MAIL; echo
export ADMIN_PASSWORD ADMIN_PASS_MAIL
sudo --preserve-env=ADMIN_PASSWORD,ADMIN_PASS_MAIL -u infraapps \
  npm run admin:creer -- --email dsi@experts-cpa.com --id-n 1 --sans-changement
unset ADMIN_PASSWORD ADMIN_PASS_MAIL
```

**Avec un mot de passe temporaire généré** : sans les variables ni `--sans-changement`, le script affiche un mot de passe (une seule fois), que l'application impose de changer à la première connexion :

```bash
sudo -u infraapps npm run admin:creer -- --email dsi@experts-cpa.com --id-n 1
```

Le script enregistre le mot de passe de connexion haché (bcrypt) : personne ne peut le relire, il se réinitialise depuis la fiche de l'utilisateur. Le mot de passe de la boîte mail est chiffré avec la clé `PASS_MAIL_ENCRYPTION_KEY` du `.env` ; il se consulte dans l'application, qui enregistre chaque consultation (bouton « Journal » de la page Gestion des Utilisateurs).

Connectez-vous ensuite sur `https://infra.example.com`. Les autres utilisateurs se créent depuis l'application (page Gestion des Utilisateurs).

### 7.6 Configuration de l'envoi d'e-mails

Dans l'application, page **Configuration E-mail** : renseignez l'adresse expéditrice IONOS, son mot de passe, les destinataires et les horaires des rapports, puis activez les robots voulus. Cette configuration sert aussi aux e-mails « mot de passe oublié » et aux e-mails automatiques :

| Événement | Destinataire |
| --- | --- |
| Ticket créé | la DSI |
| Ticket assigné à un technicien | le demandeur |
| Commentaire | l'autre partie (technicien assigné ou DSI, sinon le demandeur) |
| Ticket résolu | le demandeur, avec la solution |
| Produit passé sous son seuil (vérifié toutes les 5 minutes, e-mail groupé) | la DSI |
| Document à 60, 30 et 7 jours de son échéance (à partir de 8 h) | la DSI |
| Rapport automatique non envoyé | la DSI |
| Sauvegarde en échec | la DSI |

« La DSI » : les comptes IT_ADMIN actifs, ou les adresses de `ALERTES_EMAILS`. L'auteur d'une action n'est pas prévenu de sa propre action. `NOTIFICATIONS_EMAIL=off` coupe tous ces e-mails, sauf « mot de passe oublié » et les rapports : à utiliser sur un serveur de test alimenté par une copie de la production, sinon de vrais utilisateurs seraient prévenus.

Au premier démarrage après la mise à jour, un e-mail liste tous les produits déjà sous leur seuil.

---

## 8. Vérifications après déploiement

| Test | Commande ou action | Résultat attendu |
| --- | --- | --- |
| Service actif | `systemctl status infra-apps-api` | `active (running)`, « Base de données connectée » dans les journaux |
| API locale | `curl -s http://127.0.0.1:4000/` | `{"service":"API Gestion Matériel","status":"Online"}` |
| API et base de données | `curl -s http://127.0.0.1:4000/api/health` | `{"status":"ok","base":"ok"}` (503 si PostgreSQL ne répond pas) |
| API via le domaine | `curl -si https://infra.example.com/api/auth/me` | `401` avec `{"error":"Accès refusé. Token manquant."}` |
| Redirection HTTPS | `curl -sI http://infra.example.com` | `301` vers `https://` |
| Routes de l'application | ouvrir `https://infra.example.com/Home` puis F5 | la page se recharge (pas de 404 Apache) |
| Connexion | se connecter avec le compte admin | accès au tableau de bord, la session tient au-delà d'une minute |
| Envoi de fichiers | ajouter un document PDF de quelques Mo | document listé et consultable |
| E-mail | bouton d'envoi de test de la page Configuration E-mail | rapport reçu |
| Mot de passe oublié | depuis la page de connexion | lien reçu, commençant par `https://infra.example.com/reset-password` |
| Ports | `sudo ss -tlnp` | 4000 et 5432 sur `127.0.0.1` uniquement |

---

## 9. Exploitation

### 9.1 Mettre à jour l'application

Après un `git push` sur `master` (CI verte) :

```bash
sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh
```

En mode archive : `bash deploy/package.sh` sur le poste, `scp`, puis le script avec le chemin de l'archive.

Les migrations Prisma sont appliquées automatiquement (`prisma migrate deploy` n'exécute que les nouvelles). Une sauvegarde est faite avant chaque mise à jour.

Mode archive : les fichiers supprimés du dépôt ne sont pas supprimés sur le serveur (sans incidence en pratique). En mode Git, le dépôt du serveur ne doit pas être modifié à la main (le `git pull --ff-only` échouerait).

### 9.2 Journaux

```bash
journalctl -u infra-apps-api -f                  # API en direct (envois des robots, erreurs)
journalctl -u infra-apps-api --since "1 hour ago"
sudo tail -f /var/log/apache2/infra-apps-access.log /var/log/apache2/infra-apps-error.log
```

**Surveillance.** `https://infra.example.com/api/health` répond 200 si l'API et PostgreSQL fonctionnent, 503 ou rien sinon. Faites-la vérifier toutes les minutes depuis **une autre machine** (Uptime Kuma, Zabbix, service en ligne…) : un serveur arrêté, ou dont la base est arrêtée, ne peut pas envoyer d'alerte lui-même.

### 9.3 Redémarrer / arrêter

```bash
sudo systemctl restart infra-apps-api
sudo systemctl stop infra-apps-api
```

### 9.4 Sauvegardes automatiques

Sauvegarde quotidienne à 2 h (base au format `pg_dump -Fc` + archive de `uploads/`, conservées 14 jours dans `/var/backups/infra-apps`) :

```bash
echo '0 2 * * * root bash /opt/infra-apps/deploy/sauvegarde.sh >> /var/log/infra-apps-sauvegarde.log 2>&1' | sudo tee /etc/cron.d/infra-apps-sauvegarde
```

Si une sauvegarde échoue, les fichiers incomplets sont supprimés et la DSI reçoit un e-mail (pour le vérifier : `sudo DB_NAME=base_inexistante bash /opt/infra-apps/deploy/sauvegarde.sh`). La configuration d'envoi étant lue en base, cet e-mail ne part pas si PostgreSQL est arrêté : c'est la surveillance de `/api/health` qui le signale (§ 9.2).

Copiez ces sauvegardes **hors du serveur** (NAS, autre serveur, stockage objet), par exemple depuis une autre machine :

```bash
rsync -a admin@203.0.113.10:/var/backups/infra-apps/ /chemin/de/stockage/infra-apps/
```

(Le compte `admin` doit pouvoir lire le dossier, ou utilisez un compte dédié.)

Conservez aussi, ailleurs que sur le serveur, le fichier `backend-Prisma/.env` (en particulier `PASS_MAIL_ENCRYPTION_KEY`).

### 9.5 Restaurer

```bash
sudo systemctl stop infra-apps-api
# Base
sudo -u postgres dropdb itinfra_bdd
sudo -u postgres createdb -O itinfra itinfra_bdd
sudo -u postgres pg_restore --no-owner --role=itinfra -d itinfra_bdd /var/backups/infra-apps/db-AAAAMMJJ-HHMMSS.dump
# Fichiers
sudo rm -rf /opt/infra-apps/backend-Prisma/uploads
sudo tar -xzf /var/backups/infra-apps/uploads-AAAAMMJJ-HHMMSS.tar.gz -C /opt/infra-apps/backend-Prisma
sudo chown -R infraapps:infraapps /opt/infra-apps/backend-Prisma/uploads
sudo systemctl start infra-apps-api
```

Testez une restauration au moins une fois, sur une machine de test, avant d'en avoir besoin.

---

## 10. Reprendre des données existantes (base de développement ou ancien serveur)

Sur la machine d'origine (PowerShell ou Git Bash, outils PostgreSQL installés) :

```bash
pg_dump -Fc -U postgres -d itinfra_bdd -f itinfra.dump
```

Copiez aussi le dossier `backend-Prisma/uploads/` (documents et pièces jointes) et **la valeur de `PASS_MAIL_ENCRYPTION_KEY`** de l'ancien `.env`.

Sur le serveur, **avant** le premier `mettre-a-jour.sh` (ou après avoir arrêté l'API) :

```bash
sudo -u postgres pg_restore --no-owner --role=itinfra -d itinfra_bdd /tmp/itinfra.dump
sudo tar -xzf /tmp/uploads.tar.gz -C /opt/infra-apps/backend-Prisma   # ou rsync du dossier uploads
sudo chown -R infraapps:infraapps /opt/infra-apps/backend-Prisma/uploads
```

Puis lancez `mettre-a-jour.sh` : `prisma migrate deploy` applique seulement les migrations manquantes. Ne lancez pas `creer-admin` : les comptes existent déjà.

---

## 11. Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| `503 Service Unavailable` (ou `502`) | API arrêtée ou en erreur au démarrage | `journalctl -u infra-apps-api -n 50` |
| `configtest` : « Invalid command 'ProxyPass' » ou « 'Header' » | modules Apache non activés | `sudo a2enmod proxy proxy_http headers deflate ssl`, puis `sudo systemctl restart apache2` |
| Apache ne démarre pas : « Address already in use » | un autre serveur web (Nginx) occupe les ports 80/443 | `sudo ss -tlnp`, puis `sudo systemctl disable --now nginx` |
| Journal : « Configuration invalide : PASS_MAIL_ENCRYPTION_KEY… » | clé absente ou pas 64 caractères hexadécimaux | corriger `.env`, redémarrer |
| Journal : « Erreur de démarrage » / `P1001`, `P1000` | PostgreSQL arrêté, ou `DATABASE_URL` erronée | `systemctl status postgresql`, vérifier utilisateur / mot de passe / base |
| `403` « origine non autorisée » à chaque enregistrement | `CORS_ORIGIN` ne correspond pas exactement à l'adresse du site | même schéma (`https`), même hôte (avec ou sans `www`), sans `/` final ; redémarrer |
| Connexion acceptée mais retour immédiat à l'écran de connexion | site ouvert en HTTP : le cookie `Secure` est ignoré | passer par `https://`, vérifier la redirection Certbot |
| Appels vers `http://localhost:4000` dans la console du navigateur | `frontend/.env.production` absent au moment du build | le créer (§ 6.3) et relancer `mettre-a-jour.sh` |
| `404` Apache en rechargeant `/Home` | `FallbackResource /index.html` absent du site (vérifier aussi `infra-apps-le-ssl.conf`) | reprendre `deploy/apache-infra-apps.conf` |
| `413 Request Entity Too Large` | fichier > 25 Mo côté Apache (l'API limite à 20 Mo) | augmenter `LimitRequestBody` si besoin |
| « Trop de tentatives » pour tout le bureau | `TRUST_PROXY` absent : toutes les requêtes semblent venir d'Apache | `TRUST_PROXY=1`, redémarrer |
| Erreur Prisma « Query engine library … not found » | `node_modules` copié depuis un autre système | `rm -rf node_modules` puis `npm ci` sur le serveur (relancer le script) |
| `npm ci` échoue sur `xlsx` | accès à `cdn.sheetjs.com` bloqué | ouvrir l'accès HTTPS sortant |
| Build du frontend tué (`Killed`) | mémoire insuffisante | ajouter un swap (§ 3.2) |
| `prisma migrate deploy` échoue (`P3009`, migration en échec) | migration interrompue | lire l'erreur, corriger, puis `npx prisma migrate resolve --rolled-back NOM` ; restaurer la sauvegarde faite par le script si besoin |
| Rapports jamais reçus | port 465 sortant bloqué, mauvais identifiants IONOS, robot inactif | `journalctl -u infra-apps-api \| grep -i -E "smtp\|robot"` ; `nc -vz smtp.ionos.fr 465` |
| Rapports reçus en double | deux instances de l'API | une seule instance (pas de PM2 cluster en plus du service systemd) |
| Heures décalées dans les interventions | `CRON_TIMEZONE` modifié | remettre `Indian/Antananarivo` (ou le fuseau réel de l'entreprise) |
| Script `.sh` : `$'\r': command not found` | fins de ligne Windows | `.gitattributes` force LF pour `deploy/*` ; sinon `sed -i 's/\r$//' deploy/*.sh` |

---

## Annexe A : PM2 au lieu de systemd

Le dépôt contient `backend-Prisma/ecosystem.config.cjs`. systemd suffit et évite une dépendance de plus ; si vous préférez PM2, gardez **une seule instance en mode fork** (jamais `-i max` ou `exec_mode: cluster`), n'activez pas le service systemd en parallèle, et lancez PM2 sous le compte `infraapps` (`pm2 start ecosystem.config.cjs`, `pm2 save`, `pm2 startup systemd -u infraapps`).

## Annexe B : garder le frontend sur Vercel, API seule sur Debian

Le dépôt est lié à un projet Vercel (`frontend/vercel.json`). Pour n'héberger que l'API :

- DNS : `api.example.com` vers le serveur ; Apache avec seulement les lignes `Proxy…` et `RequestHeader` (sans `DocumentRoot` ni blocs `<Directory>`), certificat pour `api.example.com`.
- `backend-Prisma/.env` : `CORS_ORIGIN="https://infra.example.com"` (adresse du frontend Vercel), `APP_URL` identique, `TRUST_PROXY=1`.
- Vercel : variable `REACT_APP_API_URL=https://api.example.com`, puis redéployer.

Le cookie de session est déjà en `SameSite=None; Secure` pour ce cas. Certains navigateurs bloquent les cookies tiers : préférez deux sous-domaines du même domaine (`infra.` et `api.example.com`) plutôt qu'un domaine `*.vercel.app`.

## Annexe C : récapitulatif des commandes

```bash
# Installation
sudo apt install -y curl git rsync ufw apache2 certbot python3-certbot-apache postgresql
sudo a2enmod proxy proxy_http headers deflate ssl && sudo systemctl restart apache2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt install -y nodejs
# base + compte + clone + .env (§ 4.2, 5, 6)
sudo cp /opt/infra-apps/deploy/infra-apps-api.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable infra-apps-api
sudo cp /opt/infra-apps/deploy/apache-infra-apps.conf /etc/apache2/sites-available/infra-apps.conf   # + sed du domaine (§ 7.2)
sudo a2ensite infra-apps && sudo apache2ctl configtest && sudo systemctl reload apache2
sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh
sudo certbot --apache -d infra.example.com --redirect
cd /opt/infra-apps/backend-Prisma && sudo -u infraapps npm run admin:creer -- --email dsi@experts-cpa.com --id-n 1   # voir § 7.5

# Exploitation
sudo bash /opt/infra-apps/deploy/mettre-a-jour.sh     # mise à jour
journalctl -u infra-apps-api -f                       # journaux
sudo bash /opt/infra-apps/deploy/sauvegarde.sh        # sauvegarde manuelle
```
