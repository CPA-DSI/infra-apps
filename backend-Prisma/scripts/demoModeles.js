// Textes des données de démonstration (peupler-demo.js, completer-demo.js).

// ─── Tickets : demandes et solutions par type / sous-type ────────────────
export const MODELES_TICKETS = [
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Le PC ne démarre plus depuis ce matin.', 'Barrette mémoire réinsérée, le PC démarre normalement.'],
    ['DEPANNAGE', 'MATERIEL_POSTE', "L'écran clignote et s'éteint par moments.", 'Câble DisplayPort remplacé.'],
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Plusieurs touches du clavier ne répondent plus.', 'Clavier remplacé par un neuf du stock.'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', "Bourrage papier sur l'imprimante de l'open space.", "Bourrage retiré, rouleau d'entraînement nettoyé."],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', 'Le scan vers mail ne fonctionne plus sur le copieur.', 'Mot de passe SMTP du copieur mis à jour.'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', "Mes impressions restent bloquées dans la file d'attente.", "Spouleur d'impression redémarré, pilote réinstallé."],
    ['DEPANNAGE', 'RESEAU_CONNEXION', "Plus d'accès internet sur mon poste.", 'Câble réseau défectueux remplacé.'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Le VPN refuse la connexion en télétravail.', 'Certificat VPN renouvelé sur le poste.'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Le Wi-Fi décroche toutes les dix minutes en salle de réunion.', 'Borne Wi-Fi redémarrée et canal changé.'],
    ['DEPANNAGE', 'SYSTEME', 'Windows est très lent au démarrage.', 'Programmes au démarrage désactivés, disque nettoyé.'],
    ['DEPANNAGE', 'SYSTEME', 'Écran bleu à répétition depuis la dernière mise à jour.', 'Pilote graphique mis à jour.'],
    ['DEPANNAGE', 'SYSTEME', 'Les mises à jour Windows tournent en boucle.', 'Cache Windows Update vidé, mises à jour installées.'],
    ['DEPANNAGE', 'BUREAUTIQUE', "Excel se ferme tout seul à l'ouverture d'un classeur.", 'Réparation en ligne de la suite Office.'],
    ['DEPANNAGE', 'BUREAUTIQUE', "Impossible d'ouvrir les fichiers PDF joints aux mails.", 'Lecteur PDF réinstallé et associé aux fichiers PDF.'],
    ['DEPANNAGE', 'MESSAGERIE', "Outlook ne reçoit plus de mails depuis hier.", 'Profil Outlook recréé.'],
    ['DEPANNAGE', 'MESSAGERIE', 'Ma boîte mail est pleine, je ne peux plus envoyer.', 'Archivage automatique mis en place, 4 Go libérés.'],
    ['DEPANNAGE', 'COMPTE_ACCES', "J'ai oublié mon mot de passe Windows.", 'Mot de passe réinitialisé, changement imposé à la connexion.'],
    ['DEPANNAGE', 'COMPTE_ACCES', 'Je n\'ai pas accès au dossier partagé de mon équipe.', 'Utilisateur ajouté au groupe de droits du dossier.'],
    ['DEPANNAGE', 'COMPTE_ACCES', 'Mon compte est verrouillé après plusieurs essais.', 'Compte déverrouillé.'],
    ['DEPANNAGE', 'SERVEUR_PARTAGE', 'Le lecteur réseau S: est inaccessible.', 'Lecteur reconnecté, script de connexion corrigé.'],
    ['DEPANNAGE', 'SERVEUR_PARTAGE', 'La sauvegarde du NAS est signalée en échec.', "Espace libéré sur le NAS, sauvegarde relancée avec succès."],
    ['INSTALLATION', 'LOGICIEL', "Merci d'installer Adobe Acrobat Pro sur mon poste.", 'Acrobat Pro installé et licence activée.'],
    ['INSTALLATION', 'LOGICIEL', 'Besoin du logiciel de paie sur mon nouveau poste.', 'Logiciel de paie installé et connecté à la base.'],
    ['INSTALLATION', 'LOGICIEL', "Installer 7-Zip pour ouvrir les archives d'un client.", '7-Zip installé.'],
    ['INSTALLATION', 'LOGICIEL', 'Installer le client Teams sur mon poste.', 'Teams installé et compte configuré.'],
    ['AUTRE', null, "Demande d'un câble HDMI pour la salle de réunion.", 'Câble HDMI fourni depuis le stock.'],
    ['AUTRE', null, "Question sur l'achat d'un second écran.", 'Demande validée par la direction, écran commandé.'],
];

export const COMMENTAIRES_SUIVI = [
    'Pris en charge, je passe dans la matinée.',
    'Pouvez-vous me dire à quelle heure vous êtes disponible ?',
    'Le problème est revenu ce matin.',
    'Merci, je reste joignable sur mon poste.',
    'Pièce commandée, livraison prévue sous 48 h.',
];

// ─── Interventions manuelles ─────────────────────────────────────────────
// [type, sous_type, description, solution, portée]
export const MODELES_INTERVENTIONS = [
    ['DEPANNAGE', 'MATERIEL_POSTE', 'Ventilateur bruyant sur le portable', 'Ventilateur dépoussiéré', 'POSTE'],
    ['DEPANNAGE', 'IMPRIMANTE_SCANNER', 'Copieur en erreur papier', 'Capteur nettoyé', 'POSTE'],
    ['DEPANNAGE', 'RESEAU_CONNEXION', 'Prise réseau murale sans lien', 'Brassage refait dans la baie', 'POSTE'],
    ['DEPANNAGE', 'SYSTEME', 'Profil Windows corrompu', 'Profil recréé, données restaurées', 'POSTE'],
    ['DEPANNAGE', 'MESSAGERIE', 'Synchronisation du calendrier bloquée', 'Cache Outlook reconstruit', 'POSTE'],
    ['INSTALLATION', 'NOUVEAU_POSTE', "Préparation d'un poste pour un nouvel arrivant", 'Poste masterisé, comptes créés', 'POSTE'],
    ['INSTALLATION', 'LOGICIEL', 'Installation du logiciel métier', 'Installé et testé avec l\'utilisateur', 'POSTE'],
    ['INSTALLATION', 'PERIPHERIQUE', "Installation d'un second écran", 'Écran installé et paramétré', 'POSTE'],
    ['INSTALLATION', 'MISE_A_JOUR', 'Mise à jour du logiciel comptable', 'Nouvelle version déployée', 'EQUIPE'],
    ['INSTALLATION', 'SECURITE', "Déploiement de l'antivirus", 'Antivirus à jour sur les postes', 'GLOBALE'],
    ['INSTALLATION', 'SALLE_REUNION', 'Installation du système de visioconférence', 'Caméra et micro opérationnels', 'POSTE'],
    ['PREVENTIF', null, 'Mises à jour Windows du mois', 'Postes à jour et redémarrés', 'LOCALISATION'],
    ['PREVENTIF', null, 'Dépoussiérage et contrôle des postes', 'Contrôle effectué, RAS', 'LOCALISATION'],
    ['PREVENTIF', null, 'Test de restauration des sauvegardes', 'Restauration test réussie', 'GLOBALE'],
    ['DEMENAGEMENT', null, "Déplacement d'un poste vers un autre bureau", 'Poste réinstallé et testé', 'POSTE'],
    ['PRESTATAIRE', null, 'Passage du technicien du copieur', 'Kit de maintenance remplacé', 'POSTE'],
    ['ASSISTANCE', 'AIDE_BUREAUTIQUE', 'Aide sur un publipostage Word', 'Publipostage réalisé avec l\'utilisateur', 'POSTE'],
    ['ASSISTANCE', 'AIDE_MESSAGERIE_AGENDA', "Partage d'un calendrier avec l'équipe", 'Calendrier partagé', 'POSTE'],
    ['ASSISTANCE', 'COLLABORATION_VISIO', "Prise en main du partage d'écran dans Teams", 'Démonstration faite', 'POSTE'],
    ['ASSISTANCE', 'FICHIERS_PARTAGES', "Restauration d'une version précédente d'un fichier", 'Version de la veille restaurée', 'POSTE'],
    ['ASSISTANCE', 'ACCUEIL_FORMATION', "Accueil d'un nouvel arrivant", 'Présentation des outils et des règles', 'POSTE'],
    ['ASSISTANCE', 'SENSIBILISATION_SECURITE', "Mail d'hameçonnage signalé", "Mail supprimé, utilisateur sensibilisé", 'POSTE'],
    ['AUTRE', null, 'Inventaire du matériel de la salle de réunion', 'Inventaire à jour', 'POSTE'],
];
