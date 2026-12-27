// mouvementsProduits.js - Types de mouvements et calculs partagés par le
// tableau de bord « Mouvements par produit » (accueil) et l'historique d'un
// produit (page Produits & Locaux).

// Ordre d'affichage : entrées, entrées ajustement, sorties, corrections.
// `categorie` = clé renvoyée par l'API (totaux, mois, mouvements[].categorie).
// Corrections : sorties « Correction de stock… » qui ramènent le stock au
// comptage d'inventaire ; comptées à part, ce ne sont pas des distributions.
export const TYPES_MOUVEMENT = [
  { categorie: 'entrees', type: 'ENTREE', label: 'Entrée', pluriel: 'Entrées', sens: 1 },
  { categorie: 'ajustements', type: 'ENTREE_QUANTITE', label: 'Entrée ajustement', pluriel: 'Entrées ajustement', sens: 1 },
  { categorie: 'sorties', type: 'SORTIE', label: 'Sortie', pluriel: 'Sorties', sens: -1 },
  { categorie: 'corrections', type: 'SORTIE', label: 'Correction', pluriel: 'Corrections', sens: -1 },
];

export const TOUS_ACTIFS = Object.freeze({ entrees: true, ajustements: true, sorties: true, corrections: true });
export const AUCUN_ACTIF = Object.freeze({ entrees: false, ajustements: false, sorties: false, corrections: false });

export const MOIS_COURTS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

export const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');

const sensDe = (categorie) => TYPES_MOUVEMENT.find(t => t.categorie === categorie)?.sens ?? 0;

/** Mouvement d'entrée (pas de bénéficiaire). */
export const estEntree = (categorie) => sensDe(categorie) > 0;

/** Quantité pour l'affichage : valeur exacte pour une entrée (« 10 », sans « + »), « −3 » pour une sortie. */
export const quantiteSignee = (categorie, quantite) =>
  `${sensDe(categorie) < 0 ? '−' : ''}${fmt(Math.abs(quantite))}`;

// Unité de comptage d'un produit. Pas de champ en base : déduite du nom.
// Produits au mètre (motifs sur le nom sans accents, en minuscules) ; tous les
// autres se comptent en pièces.
const PRODUITS_AU_METRE = [/^cable reseau\b/];
const nomNormalise = (nom) => String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** « m » ou « pièce ». */
export const uniteProduit = (nom) => (PRODUITS_AU_METRE.some(motif => motif.test(nomNormalise(nom))) ? 'm' : 'pièce');

/** Libellé de l'unité pour une quantité : « m », « pièce » (0 ou 1), « pièces ». */
export const libelleUnite = (unite, quantite = 2) =>
  (unite === 'm' ? 'm' : Math.abs(Number(quantite) || 0) >= 2 ? 'pièces' : 'pièce');

/** « 2026-03-10 » → « 10/03/2026 » (sans passer par Date : pas de décalage de fuseau). */
export const dateFr = (iso) => {
  const [a, m, j] = String(iso || '').slice(0, 10).split('-');
  return a && m && j ? `${j}/${m}/${a}` : '—';
};

/** Volume (somme des quantités) des types actifs. */
export const volumeActif = (totaux, actifs = TOUS_ACTIFS) =>
  TYPES_MOUVEMENT.reduce((s, t) => s + (actifs[t.categorie] ? Number(totaux?.[t.categorie]) || 0 : 0), 0);

/** Entrées + ajustements − sorties − corrections. */
export const solde = (totaux) =>
  (Number(totaux?.entrees) || 0) + (Number(totaux?.ajustements) || 0)
  - (Number(totaux?.sorties) || 0) - (Number(totaux?.corrections) || 0);

/**
 * Classement des produits sur les types actifs : produits sans mouvement de ces
 * types retirés, du plus au moins mouvementé, limité à `n`. Les corrections ne
 * comptent pas dans le rang (une grosse correction d'inventaire ne fait pas d'un
 * produit un produit « mouvementé ») : elles départagent seulement les égalités.
 */
export const classerProduits = (produits, actifs = TOUS_ACTIFS, n = 10) => {
  const horsCorrections = { ...actifs, corrections: false };
  return (Array.isArray(produits) ? produits : [])
    .map(p => ({ ...p, volume: volumeActif(p.totaux, actifs), rang: volumeActif(p.totaux, horsCorrections) }))
    .filter(p => p.volume > 0)
    .sort((a, b) => (b.rang - a.rang) || (b.volume - a.volume) || String(a.nom_produit).localeCompare(String(b.nom_produit)))
    .slice(0, n);
};

/** Mouvements dont la catégorie est active. */
export const filtrerMouvements = (mouvements, actifs = TOUS_ACTIFS) =>
  (Array.isArray(mouvements) ? mouvements : []).filter(m => actifs[m.categorie]);

/** Nombre de mouvements par catégorie (onglets). */
export const compterParCategorie = (mouvements) => {
  const compte = { tous: 0, entrees: 0, ajustements: 0, sorties: 0, corrections: 0 };
  (Array.isArray(mouvements) ? mouvements : []).forEach(m => {
    if (m.categorie in compte) { compte[m.categorie] += 1; compte.tous += 1; }
  });
  return compte;
};

/**
 * Séries ApexCharts des 12 mois pour les types actifs.
 * `miroir` : les sorties sont en négatif (sous l'axe), pour un graphique empilé.
 */
export const seriesMensuelles = (mois, actifs = TOUS_ACTIFS, { miroir = false } = {}) => {
  const lignes = Array.from({ length: 12 }, (_, i) => (Array.isArray(mois) ? mois : []).find(m => m.mois === i + 1) || {});
  return TYPES_MOUVEMENT
    .filter(t => actifs[t.categorie])
    .map(t => ({
      name: t.pluriel,
      categorie: t.categorie,
      data: lignes.map(l => {
        const v = Number(l[t.categorie]) || 0;
        return miroir && t.sens < 0 ? -v : v;
      }),
    }));
};

/** Années sélectionnables, de la plus récente à la plus ancienne. */
export const anneesEntre = (min, max) => {
  const debut = Number(min), fin = Number(max);
  if (!Number.isInteger(debut) || !Number.isInteger(fin) || fin < debut) return [];
  return Array.from({ length: fin - debut + 1 }, (_, i) => fin - i);
};
