// mouvementsProduits.js - Types de mouvements et calculs partagés par le
// tableau de bord « Mouvements par produit » (accueil) et l'historique d'un
// produit (page Produits & Locaux).

// Ordre d'affichage : entrées, entrées ajustement, sorties.
// `categorie` = clé renvoyée par l'API (totaux, mois, mouvements[].categorie).
export const TYPES_MOUVEMENT = [
  { categorie: 'entrees', type: 'ENTREE', label: 'Entrée', pluriel: 'Entrées', sens: 1 },
  { categorie: 'ajustements', type: 'ENTREE_QUANTITE', label: 'Entrée ajustement', pluriel: 'Entrées ajustement', sens: 1 },
  { categorie: 'sorties', type: 'SORTIE', label: 'Sortie', pluriel: 'Sorties', sens: -1 },
];

export const TOUS_ACTIFS = Object.freeze({ entrees: true, ajustements: true, sorties: true });

export const MOIS_COURTS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];

export const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');

const sensDe = (categorie) => TYPES_MOUVEMENT.find(t => t.categorie === categorie)?.sens ?? 0;

/** Quantité signée pour l'affichage : « +10 », « −3 ». */
export const quantiteSignee = (categorie, quantite) =>
  `${sensDe(categorie) < 0 ? '−' : '+'}${fmt(Math.abs(quantite))}`;

/** « 2026-03-10 » → « 10/03/2026 » (sans passer par Date : pas de décalage de fuseau). */
export const dateFr = (iso) => {
  const [a, m, j] = String(iso || '').slice(0, 10).split('-');
  return a && m && j ? `${j}/${m}/${a}` : '—';
};

/** Volume (somme des quantités) des types actifs. */
export const volumeActif = (totaux, actifs = TOUS_ACTIFS) =>
  TYPES_MOUVEMENT.reduce((s, t) => s + (actifs[t.categorie] ? Number(totaux?.[t.categorie]) || 0 : 0), 0);

/** Entrées + ajustements − sorties. */
export const solde = (totaux) =>
  (Number(totaux?.entrees) || 0) + (Number(totaux?.ajustements) || 0) - (Number(totaux?.sorties) || 0);

/**
 * Classement des produits sur les types actifs : produits sans mouvement de ces
 * types retirés, du plus au moins mouvementé, limité à `n`.
 */
export const classerProduits = (produits, actifs = TOUS_ACTIFS, n = 10) =>
  (Array.isArray(produits) ? produits : [])
    .map(p => ({ ...p, volume: volumeActif(p.totaux, actifs) }))
    .filter(p => p.volume > 0)
    .sort((a, b) => (b.volume - a.volume) || String(a.nom_produit).localeCompare(String(b.nom_produit)))
    .slice(0, n);

/** Mouvements dont la catégorie est active. */
export const filtrerMouvements = (mouvements, actifs = TOUS_ACTIFS) =>
  (Array.isArray(mouvements) ? mouvements : []).filter(m => actifs[m.categorie]);

/** Nombre de mouvements par catégorie (onglets). */
export const compterParCategorie = (mouvements) => {
  const compte = { tous: 0, entrees: 0, ajustements: 0, sorties: 0 };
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
