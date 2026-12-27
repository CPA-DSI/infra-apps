import {
  TOUS_ACTIFS, quantiteSignee, dateFr, volumeActif, solde, classerProduits, filtrerMouvements,
  compterParCategorie, seriesMensuelles, anneesEntre, estEntree, uniteProduit, libelleUnite,
} from './mouvementsProduits';

const produit = (id, nom, entrees, ajustements, sorties) => ({ id_produit: id, nom_produit: nom, totaux: { entrees, ajustements, sorties } });

describe('mouvementsProduits', () => {
  test('quantiteSignee : valeur exacte pour les entrées et ajustements, − pour les sorties', () => {
    expect(quantiteSignee('entrees', 10)).toBe('10');
    expect(quantiteSignee('ajustements', 1200)).toMatch(/^1\s?200$/);
    expect(quantiteSignee('sorties', 3)).toBe('−3');
    expect(quantiteSignee('corrections', 900)).toMatch(/^−900$/);
  });

  test('uniteProduit et libelleUnite : le câble réseau en mètres, le reste en pièces', () => {
    expect(uniteProduit('Câble réseau')).toBe('m');
    expect(uniteProduit('  CABLE RESEAU cat 6')).toBe('m');
    expect(uniteProduit('Souris USB avec fil')).toBe('pièce');
    expect(uniteProduit(null)).toBe('pièce');
    expect([libelleUnite('m', 900), libelleUnite('pièce', 0), libelleUnite('pièce', 1), libelleUnite('pièce', -2), libelleUnite('pièce')])
      .toEqual(['m', 'pièce', 'pièce', 'pièces', 'pièces']);
  });

  test('estEntree : entrées et ajustements, pas les sorties ni les corrections', () => {
    expect([estEntree('entrees'), estEntree('ajustements'), estEntree('sorties'), estEntree('corrections')]).toEqual([true, true, false, false]);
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
    expect(solde({ ...totaux, corrections: 20 })).toBe(-8);
  });

  test('classerProduits : une correction d\'inventaire ne fait pas monter un produit au classement', () => {
    const produits = [
      { id_produit: 1, nom_produit: 'Câble', totaux: { entrees: 100, ajustements: 0, sorties: 100, corrections: 900 } },
      { id_produit: 2, nom_produit: 'Souris', totaux: { entrees: 300, ajustements: 0, sorties: 200, corrections: 0 } },
      { id_produit: 3, nom_produit: 'Batterie', totaux: { entrees: 0, ajustements: 0, sorties: 0, corrections: 5 } },
    ];
    expect(classerProduits(produits).map(p => p.id_produit)).toEqual([2, 1, 3]);
    // Corrections masquées : le produit qui n'a que des corrections disparaît
    expect(classerProduits(produits, { ...TOUS_ACTIFS, corrections: false }).map(p => p.id_produit)).toEqual([2, 1]);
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
    expect(compterParCategorie([...mouvements, { categorie: 'corrections' }])).toEqual({ tous: 4, entrees: 1, ajustements: 0, sorties: 2, corrections: 1 });
  });

  test('seriesMensuelles : 12 mois, sorties négatives en miroir, types masqués retirés', () => {
    const mois = [{ mois: 2, entrees: 4, ajustements: 1, sorties: 3, corrections: 9 }];
    const series = seriesMensuelles(mois, TOUS_ACTIFS, { miroir: true });
    expect(series.map(s => s.categorie)).toEqual(['entrees', 'ajustements', 'sorties', 'corrections']);
    expect(series[3].data[1]).toBe(-9);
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
