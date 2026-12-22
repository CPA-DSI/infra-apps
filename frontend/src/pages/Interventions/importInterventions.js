// Lecture du fichier Excel d'import des interventions (même format que l'export
// de la page). Convertit les libellés en codes et contrôle le format de chaque
// ligne ; le serveur (POST /api/interventions/import) vérifie ensuite matériel,
// local, ticket et doublons.
import { TYPE_CONFIG, SOUS_TYPE_CONFIG, PORTEE_CONFIG } from './interventionConfig';

export const MAX_LIGNES_IMPORT = 2000; // même limite que le backend

// Options de XLSX.utils.sheet_to_json pour lireLignesImport. blankrows : les lignes
// vides sont gardées (puis ignorées par lireLignesImport) pour que le numéro de
// ligne affiché reste celui d'Excel ; sans elles, il se décale après chaque ligne vide.
export const OPTIONS_LECTURE_IMPORT = { defval: '', raw: true, blankrows: true };
const DUREE_MAX_MINUTES = 7 * 24 * 60;
const DUREE_LONGUE_MINUTES = 8 * 60;

// « Durée (hh:mm) » -> « duree hh mm » ; casse, accents et ponctuation ignorés
export const normaliser = v => String(v ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// En-têtes reconnus (export actuel + variantes courantes). Origine est ignorée
// (origine = « Import »). Technicien et Utilisateur (« 1 », « N°1 », « 1 - Nom » ou
// nom) sont envoyés tels quels : le serveur les retrouve ; technicien vide = la
// personne qui importe ; l'utilisateur du poste prime sur la colonne Utilisateur.
const COLONNES = {
  id: ['id', 'n', 'no', 'numero', 'id intervention'],
  date: ['date', 'date intervention', 'date et heure'],
  type: ['type'],
  sous_type: ['sous type', 'soustype'],
  description: ['description'],
  solution: ['solution'],
  duree: ['duree hh mm', 'duree', 'duree minutes'],
  technicien: ['technicien'],
  materiel: ['materiel', 'code pc', 'poste'],
  utilisateur: ['utilisateur', 'beneficiaire'],
  local: ['local'],
  ticket: ['ticket', 'numero ticket', 'n ticket'],
  cloture: ['cloture du ticket', 'cloture ticket', 'cloture'],
  bloque: ['utilisateur bloque', 'bloque'],
  // Intervention collective (vide = Poste) ; PC concernés est ignoré (relevé par le serveur)
  portee: ['portee'],
  localisation: ['localisation', 'salle'],
  equipe: ['equipe'],
};
const OBLIGATOIRES = { date: 'Date', type: 'Type', description: 'Description' };

const TYPES = new Map(Object.entries(TYPE_CONFIG).flatMap(([code, { label }]) => [[normaliser(code), code], [normaliser(label), code]]));
const SOUS_TYPES = Object.fromEntries(Object.entries(SOUS_TYPE_CONFIG).map(([type, liste]) => [
  type,
  new Map(Object.entries(liste).flatMap(([code, { label }]) => [[normaliser(code), code], [normaliser(label), code]])),
]));

// « Salle » : ancien nom de la portée Localisation
const PORTEES = new Map([
  ...Object.entries(PORTEE_CONFIG).flatMap(([code, { label }]) => [[normaliser(code), code], [normaliser(label), code]]),
  ['salle', 'LOCALISATION'],
]);

const vide = v => v === undefined || v === null || String(v).trim() === '';
const pad = n => String(n).padStart(2, '0');

// Nombre Excel (jours depuis le 30/12/1899, heure en fraction) -> composantes
// lues en UTC : l'heure affichée dans Excel, quel que soit le fuseau du navigateur.
const depuisSerieExcel = (serie) => {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(serie * 1440) * 60000);
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()];
};

// Date -> 'AAAA-MM-JJTHH:mm' (heure locale du serveur), ou null si illisible.
// Accepte « 27/11/2026 15:35 », « 27/11/2026 », « 2026-11-27 15:35 » et une date Excel.
export const lireDate = (v) => {
  let p = null;
  if (typeof v === 'number' && v > 0) p = depuisSerieExcel(v);
  else {
    const s = String(v ?? '').trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2})[:h](\d{2})(?::\d{2})?)?$/);
    if (m) p = [+m[3], +m[2], +m[1], +(m[4] || 0), +(m[5] || 0)];
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/);
    if (m) p = [+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0)];
  }
  if (!p) return null;
  const [a, mo, j, h, mi] = p;
  const controle = new Date(a, mo - 1, j);
  if (controle.getFullYear() !== a || controle.getMonth() !== mo - 1 || controle.getDate() !== j || h > 23 || mi > 59) return null;
  return `${a}-${pad(mo)}-${pad(j)}T${pad(h)}:${pad(mi)}`;
};

// Durée -> minutes ; null si vide, NaN si illisible.
// « 00:30 », « 1:15:00 », « 1h30 » ; heure Excel (fraction de jour) ; nombre entier = minutes.
export const lireDuree = (v) => {
  if (vide(v)) return null;
  if (typeof v === 'number') return v < 1 ? Math.round(v * 1440) : (Number.isInteger(v) ? v : NaN);
  const s = String(v).trim();
  const m = s.match(/^(\d{1,3})(?::|h|H)(\d{2})?(?::\d{2})?$/);
  if (m && (m[2] === undefined || +m[2] < 60) && !(s.includes(':') && m[2] === undefined)) {
    return +m[1] * 60 + (m[2] ? +m[2] : 0);
  }
  return /^\d+$/.test(s) ? +s : NaN;
};

// Oui / Non -> booléen ; null si illisible
export const lireOuiNon = (v) => {
  if (v === true || v === false) return v;
  const s = normaliser(v);
  if (['', 'non', 'n', 'false', 'faux', '0'].includes(s)) return false;
  if (['oui', 'o', 'x', 'true', 'vrai', '1'].includes(s)) return true;
  return null;
};

// En-têtes du fichier -> clé interne (COLONNES) ; clé -> nom réel de la colonne
const associerColonnes = (entetes) => {
  const colonnes = {};
  for (const entete of entetes) {
    const n = normaliser(entete);
    const cle = Object.keys(COLONNES).find(k => COLONNES[k].includes(n));
    if (cle && !colonnes[cle]) colonnes[cle] = entete;
  }
  return colonnes;
};

const lireLigne = (brute, colonnes, numero) => {
  const val = cle => (colonnes[cle] ? brute[colonnes[cle]] : '');
  const txt = cle => String(val(cle) ?? '').trim();
  const erreurs = [];
  const avertissements = [];

  const date = lireDate(val('date'));
  if (!date) erreurs.push(vide(val('date')) ? 'Date manquante.' : `Date « ${txt('date')} » illisible (attendu JJ/MM/AAAA hh:mm).`);

  const type = TYPES.get(normaliser(val('type')));
  if (!type) erreurs.push(vide(val('type')) ? 'Type manquant.' : `Type « ${txt('type')} » inconnu.`);

  let sousType = '';
  if (type && !vide(val('sous_type'))) {
    if (!SOUS_TYPES[type]) avertissements.push(`Sous-type ignoré : le type ${TYPE_CONFIG[type].label} n'en a pas.`);
    else {
      sousType = SOUS_TYPES[type].get(normaliser(val('sous_type')));
      if (!sousType) erreurs.push(`Sous-type « ${txt('sous_type')} » inconnu pour ${TYPE_CONFIG[type].label}.`);
    }
  }

  const description = txt('description');
  if (!description) erreurs.push('Description manquante.');

  const duree = lireDuree(val('duree'));
  if (Number.isNaN(duree)) erreurs.push(`Durée « ${txt('duree')} » illisible (attendu hh:mm).`);
  else if (duree > DUREE_MAX_MINUTES) erreurs.push('Durée trop longue (7 jours maximum).');
  else if (duree > DUREE_LONGUE_MINUTES) avertissements.push(`Durée de ${Math.floor(duree / 60)} h : à vérifier.`);

  const portee = vide(val('portee')) ? 'POSTE' : PORTEES.get(normaliser(val('portee')));
  if (!portee) erreurs.push(`Portée « ${txt('portee')} » inconnue (Poste, Localisation, Équipe ou Globale).`);
  else if (portee === 'LOCALISATION' && !txt('localisation')) erreurs.push('Portée Localisation : la colonne Localisation est obligatoire.');
  else if (portee === 'EQUIPE' && !txt('equipe')) erreurs.push('Portée Équipe : la colonne Équipe est obligatoire.');

  const bloque = lireOuiNon(val('bloque'));
  if (bloque === null) erreurs.push(`« Utilisateur bloqué » doit valoir Oui ou Non (« ${txt('bloque')} »).`);

  if (lireOuiNon(val('cloture')) === true && txt('ticket')) {
    avertissements.push('Clôture du ticket non reprise : le ticket est seulement lié.');
  }

  const id = Number(val('id'));
  return {
    ligne: numero,
    erreurs,
    avertissements,
    donnees: erreurs.length ? null : {
      ligne: numero,
      ...(Number.isInteger(id) && id > 0 && { id_intervention: id }),
      date_intervention: date,
      type,
      sous_type: sousType || '',
      description,
      solution: txt('solution'),
      duree_minutes: duree,
      code_pc: txt('materiel'),
      local: txt('local'),
      ticket: txt('ticket'),
      utilisateur_bloque: bloque,
      technicien: txt('technicien'),
      utilisateur: txt('utilisateur'),
      portee,
      localisation: portee === 'LOCALISATION' ? txt('localisation') : '',
      equipe: portee === 'EQUIPE' ? txt('equipe') : '',
    },
  };
};

/**
 * Lignes brutes (XLSX.utils.sheet_to_json(feuille, OPTIONS_LECTURE_IMPORT))
 * -> { erreur } si le fichier est inutilisable, sinon { lignes: [{ ligne, erreurs,
 * avertissements, donnees }] } (donnees = null si la ligne est invalide).
 * Les lignes vides sont ignorées ; le numéro de ligne est celui d'Excel (en-tête = 1).
 */
export const lireLignesImport = (brutes) => {
  if (!brutes.length) return { erreur: 'Le fichier ne contient aucune ligne.' };
  const colonnes = associerColonnes(Object.keys(brutes[0]));
  const manquantes = Object.keys(OBLIGATOIRES).filter(k => !colonnes[k]).map(k => OBLIGATOIRES[k]);
  if (manquantes.length) {
    return { erreur: `Colonne${manquantes.length > 1 ? 's' : ''} obligatoire${manquantes.length > 1 ? 's' : ''} absente${manquantes.length > 1 ? 's' : ''} : ${manquantes.join(', ')}. Partez d'un export de cette page.` };
  }
  const lignes = brutes
    .map((brute, i) => ({ brute, numero: i + 2 }))
    .filter(({ brute }) => Object.values(brute).some(v => !vide(v)))
    .map(({ brute, numero }) => lireLigne(brute, colonnes, numero));
  if (!lignes.length) return { erreur: 'Le fichier ne contient aucune ligne.' };
  if (lignes.length > MAX_LIGNES_IMPORT) {
    return { erreur: `Le fichier contient ${lignes.length} lignes : ${MAX_LIGNES_IMPORT} maximum par import.` };
  }
  return { lignes };
};

// Lignes envoyées au serveur : celles dont le format est correct
export const lignesAEnvoyer = lignes => lignes.filter(l => l.donnees).map(l => l.donnees);

/**
 * Aperçu affiché : contrôles du navigateur + réponse du serveur (aperçu).
 * Renvoie { total, a_importer, doublons, erreurs, lignes } où lignes ne garde
 * que les lignes à signaler (erreur, doublon ou avertissement), dans l'ordre du fichier.
 */
export const fusionnerApercu = (lignes, rapport) => {
  const serveur = new Map((rapport?.lignes || []).map(l => [l.ligne, l]));
  const fusion = lignes.map((l) => {
    if (l.erreurs.length) return { ligne: l.ligne, statut: 'erreur', messages: l.erreurs };
    const s = serveur.get(l.ligne) || { statut: 'erreur', message: 'Ligne non vérifiée par le serveur.' };
    if (s.statut === 'ok') return { ligne: l.ligne, statut: 'ok', messages: [...l.avertissements, ...(s.avertissements || [])] };
    return { ligne: l.ligne, statut: s.statut, messages: [s.message] };
  });
  const compter = statut => fusion.filter(l => l.statut === statut).length;
  return {
    total: fusion.length,
    a_importer: compter('ok'),
    doublons: compter('doublon'),
    erreurs: compter('erreur'),
    lignes: fusion.filter(l => l.statut !== 'ok' || l.messages.length),
  };
};
