import {
  TOUS_ACTIFS, quantiteSignee, dateFr, volumeActif, solde, classerProduits, filtrerMouvements,
  compterParCategorie, seriesMensuelles, anneesEntre,
} from './mouvementsProduits';

const produit = (id, nom, entrees, ajustements, sorties) => ({ id_produit: id, nom_produit: nom, totaux: { entrees, ajustements, sorties } });

describe('mouvementsProduits', () => {
  test('quantiteSignee : + pour les entrées et ajustements, − pour les sorties', () => {
    expect(quantiteSignee('entrees', 10)).toBe('+10');
    expect(quantiteSignee('ajustements', 1200)).toMatch(/^\+1\s?200$/);
    expect(quantiteSignee('sorties', 3)).toBe('−3');
  });

  test('dateFr sans décalage de fuseau', () => {
    expect(dateFr('2026-03-01')).toBe('01/03/2026');
    expect(dateFr(null)).toBe('—');
  });

  test('volumeActif et solde', () => {
    const totaux = { entrees: 10, ajustements: 5, sorties: 3 };
    expect(volumeActif(totaux)).toBe(18);
    expect(volumeActif(totaux, { entrees: false, ajustements: true, sorties: true })).toBe(8);
    expect(solde(totaux)).toBe(12);
  });

  test('classerProduits : tri sur les types actifs, produits sans volume retirés, limite', () => {
    const produits = [produit(1, 'Souris', 10, 0, 2), produit(2, 'Clavier', 0, 0, 6), produit(3, 'Câble', 0, 1, 0)];
    expect(classerProduits(produits).map(p => p.id_produit)).toEqual([1, 2, 3]);
    expect(classerProduits(produits, { ...TOUS_ACTIFS, entrees: false }).map(p => p.id_produit)).toEqual([2, 1, 3]);
    expect(classerProduits(produits, { entrees: false, ajustements: false, sorties: true }).map(p => p.id_produit)).toEqual([2, 1]);
    expect(classerProduits(produits, TOUS_ACTIFS, 1)).toHaveLength(1);
    expect(classerProduits(undefined)).toEqual([]);
  });

  test('filtrerMouvements et compterParCategorie', () => {
    const mouvements = [{ categorie: 'sorties' }, { categorie: 'entrees' }, { categorie: 'sorties' }];
    expect(filtrerMouvements(mouvements, { entrees: false, ajustements: false, sorties: true })).toHaveLength(2);
    expect(compterParCategorie(mouvements)).toEqual({ tous: 3, entrees: 1, ajustements: 0, sorties: 2 });
  });

  test('seriesMensuelles : 12 mois, sorties négatives en miroir, types masqués retirés', () => {
    const mois = [{ mois: 2, entrees: 4, ajustements: 1, sorties: 3 }];
    const series = seriesMensuelles(mois, TOUS_ACTIFS, { miroir: true });
    expect(series.map(s => s.categorie)).toEqual(['entrees', 'ajustements', 'sorties']);
    expect(series[0].data).toHaveLength(12);
    expect(series[0].data[1]).toBe(4);
    expect(series[2].data[1]).toBe(-3);
    expect(seriesMensuelles(mois)[2].data[1]).toBe(3);
    expect(seriesMensuelles(mois, { entrees: true, ajustements: false, sorties: false }).map(s => s.categorie)).toEqual(['entrees']);
  });

  test('anneesEntre : de la plus récente à la plus ancienne', () => {
    expect(anneesEntre(2024, 2026)).toEqual([2026, 2025, 2024]);
    expect(anneesEntre(2026, 2024)).toEqual([]);
  });
});
