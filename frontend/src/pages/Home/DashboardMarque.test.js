import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardMarque, { repartitionMarques, pcsDeLaLigne, faitsMarquants } from './DashboardMarque';
import { fetchMarquesWithCount, fetchAllMateriels, fetchComparatifMarques } from '../../services/api';

vi.mock('../../services/api', () => ({
  fetchMarquesWithCount: vi.fn(), fetchAllMateriels: vi.fn(), fetchComparatifMarques: vi.fn(),
}));

// Ligne du comparatif renvoyé par GET /marques/comparatif
const stats = (id, nom, nombre, extra = {}) => ({
  id_marque: id, nom_marque: nom, nombre, avec_date: nombre, age_moyen: 3,
  en_panne: 0, en_panne_pct: 0, ...extra,
});
const PARC = stats(null, 'parc', 60, { age_moyen: 3.4, en_panne: 4, en_panne_pct: 6.7 });

const marque = (id, nom, n, url = null) => ({ id_marque: id, nom_marque: nom, nombre_equipements: n, url });
const pc = (id, idMarque, code, extra = {}) => ({
  id_materiels: id, id_marque: idMarque, code_pc: code, utilisateur: `Utilisateur ${id}`,
  equipe: 'Audit', nom_local: 'BNI', etat_pc: 'Bon', est_vide: false, ...extra,
});

const afficher = () => render(<MemoryRouter><DashboardMarque /></MemoryRouter>);
const barres = () => within(screen.getByRole('list', { name: 'Ordinateurs par marque' })).getAllByRole('button');

beforeEach(() => vi.clearAllMocks());

describe('repartitionMarques', () => {
  test('trie, ignore les marques sans PC et calcule les parts', () => {
    const r = repartitionMarques([marque(1, 'HP', 30), marque(2, 'Vide', 0), marque(3, 'Dell', 70)]);
    expect(r.total).toBe(100);
    expect(r.nbMarques).toBe(2);
    expect(r.premiere.nom).toBe('Dell');
    expect(r.deuxieme.nom).toBe('HP');
    expect(r.lignes.map(l => [l.nom, l.n, l.part, l.largeur, l.ids])).toEqual([
      ['Dell', 70, '70 %', '100%', [3]],
      ['HP', 30, '30 %', `${(30 / 70) * 100}%`, [1]],
    ]);
  });

  test('regroupe les marques au-delà du maximum dans « Autres », avec leurs identifiants', () => {
    const marques = Array.from({ length: 6 }, (_, i) => marque(i, `M${i}`, 60 - i * 10));
    const { lignes } = repartitionMarques(marques, 3);
    expect(lignes.map(l => l.nom)).toEqual(['M0', 'M1', 'M2', 'Autres (3 marques)']);
    expect(lignes[3]).toMatchObject({ n: 30 + 20 + 10, autres: true, ids: [3, 4, 5] });
  });

  test('pas de « Autres » pour une seule marque en trop', () => {
    const marques = Array.from({ length: 4 }, (_, i) => marque(i, `M${i}`, 10 - i));
    expect(repartitionMarques(marques, 3).lignes.map(l => l.nom)).toEqual(['M0', 'M1', 'M2', 'M3']);
  });

  test('une très petite part s\'affiche « < 1 % »', () => {
    const { lignes } = repartitionMarques([marque(1, 'Dell', 999), marque(2, 'Acer', 1)]);
    expect(lignes[1].part).toBe('< 1 %');
  });

  test('ne garde que les adresses web comme site de la marque', () => {
    const { lignes } = repartitionMarques([
      marque(1, 'HP', 3, 'https://support.hp.com'), marque(2, 'Dell', 2, 'javascript:alert(1)'), marque(3, 'Acer', 1, 'null'),
    ]);
    expect(lignes.map(l => l.url)).toEqual(['https://support.hp.com', null, null]);
  });

  test('liste vide ou absente', () => {
    expect(repartitionMarques(null)).toMatchObject({ total: 0, nbMarques: 0, premiere: null, deuxieme: null, lignes: [] });
  });
});

describe('pcsDeLaLigne', () => {
  test('garde les PC des marques de la ligne, sans les fiches « Sans poste », triés par code', () => {
    const pcs = pcsDeLaLigne([
      pc(1, 1, 'PC-10'), pc(2, 2, 'PC-01'), pc(3, 1, 'PC-2'), pc(4, 1, 'PC-03', { est_vide: true }), pc(5, 3, 'PC-05'),
    ], { ids: [1, 3] });
    expect(pcs.map(p => p.code_pc)).toEqual(['PC-2', 'PC-05', 'PC-10']);
  });
});

describe('DashboardMarque', () => {
  test('en-tête, bandeau de la marque en tête et une barre par marque', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'Dell', 3), marque(2, 'HP', 1)]);
    afficher();

    expect(await screen.findByRole('heading', { name: 'Dashboard Marques' })).toBeInTheDocument();
    expect(screen.getByText(/Mis à jour :/)).toBeInTheDocument();
    expect(screen.getByText('Marque la plus utilisée')).toBeInTheDocument();
    expect(screen.getByText('3 ordinateurs · 75 % du parc')).toBeInTheDocument();
    expect(screen.getByText('devant HP (1)')).toBeInTheDocument();
    expect(barres().map(b => b.textContent)).toEqual(['Dell375 %', 'HP125 %']);
    expect(fetchAllMateriels).not.toHaveBeenCalled();
  });

  test('clic sur une marque : ses PC, le lien vers Matériels et le site de la marque', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'Dell', 2, 'https://www.dell.com/support'), marque(2, 'HP', 1)]);
    fetchAllMateriels.mockResolvedValue([pc(1, 1, 'PC-01'), pc(2, 2, 'PC-02'), pc(3, 1, 'PC-03', { etat_pc: null })]);
    afficher();

    fireEvent.click(await screen.findByRole('button', { name: /^Dell/ }));
    const panneau = await screen.findByRole('region', { name: 'PC de la marque Dell' });
    expect(await within(panneau).findByRole('table')).toBeInTheDocument();

    const lignes = within(panneau).getAllByRole('row').slice(1).map(r => [...r.querySelectorAll('td')].map(td => td.textContent));
    expect(lignes).toEqual([
      ['PC-01', 'Utilisateur 1', 'Audit', 'BNI', 'Bon'],
      ['PC-03', 'Utilisateur 3', 'Audit', 'BNI', 'Non défini'],
    ]);
    expect(within(panneau).getByRole('heading', { name: 'Dell · 2 PC' })).toBeInTheDocument();
    expect(within(panneau).getByRole('link', { name: 'Ouvrir dans Matériels, filtré sur Dell' }))
      .toHaveAttribute('href', '/Materiels?marque=Dell');
    expect(within(panneau).getByRole('link', { name: /Site de Dell/ }))
      .toHaveAttribute('href', 'https://www.dell.com/support');
    expect(screen.getByRole('button', { name: /^Dell/ })).toHaveAttribute('aria-pressed', 'true');

    // Une autre marque : les PC déjà chargés servent, sans nouvel appel ; pas de site connu
    fireEvent.click(screen.getByRole('button', { name: /^HP/ }));
    const hp = screen.getByRole('region', { name: 'PC de la marque HP' });
    expect(within(hp).getAllByRole('row')).toHaveLength(2);
    expect(within(hp).queryByRole('link', { name: /Site de/ })).not.toBeInTheDocument();
    expect(fetchAllMateriels).toHaveBeenCalledTimes(1);

    // Fermer
    fireEvent.click(within(hp).getByRole('button', { name: 'Fermer la liste des PC' }));
    expect(screen.queryByRole('region', { name: /PC de la marque/ })).not.toBeInTheDocument();
  });

  test('un second clic sur la même marque referme la liste', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'Dell', 1)]);
    fetchAllMateriels.mockResolvedValue([pc(1, 1, 'PC-01')]);
    afficher();

    const dell = await screen.findByRole('button', { name: /^Dell/ });
    fireEvent.click(dell);
    expect(await screen.findByRole('region', { name: 'PC de la marque Dell' })).toBeInTheDocument();
    fireEvent.click(dell);
    expect(screen.queryByRole('region', { name: 'PC de la marque Dell' })).not.toBeInTheDocument();
  });

  test('erreur au chargement des PC, puis nouvel essai', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'Dell', 1)]);
    fetchAllMateriels.mockRejectedValueOnce(new Error('Serveur indisponible'))
      .mockResolvedValueOnce([pc(1, 1, 'PC-01')]);
    afficher();

    fireEvent.click(await screen.findByRole('button', { name: /^Dell/ }));
    const panneau = await screen.findByRole('region', { name: 'PC de la marque Dell' });
    expect(await within(panneau).findByText(/Serveur indisponible/)).toBeInTheDocument();
    fireEvent.click(within(panneau).getByRole('button', { name: 'Réessayer' }));
    expect(await within(panneau).findByText('PC-01')).toBeInTheDocument();
  });

  test('aucun PC : message vide, sans bandeau', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'Dell', 0)]);
    afficher();
    expect(await screen.findByText('Aucun PC rattaché à une marque.')).toBeInTheDocument();
    expect(screen.queryByText('Marque la plus utilisée')).not.toBeInTheDocument();
  });

  test('erreur au premier chargement, puis nouvel essai', async () => {
    fetchMarquesWithCount.mockRejectedValueOnce(new Error('Serveur indisponible'))
      .mockResolvedValueOnce([marque(1, 'Dell', 2)]);
    afficher();

    expect(await screen.findByText(/Serveur indisponible/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('2 ordinateurs · 100 % du parc')).toBeInTheDocument();
    expect(fetchMarquesWithCount).toHaveBeenCalledTimes(2);
  });
});

describe('faitsMarquants', () => {
  const comparatif = {
    parc: PARC,
    marques: [
      stats(1, 'HP', 30, { age_moyen: 4.3, en_panne: 3, en_panne_pct: 10 }),
      stats(2, 'Dell', 20, { age_moyen: 2.1, en_panne: 1, en_panne_pct: 5 }),
      stats(3, 'Asus', 6, { age_moyen: 2.8, en_panne: 0, en_panne_pct: 0 }),
      stats(4, 'Mini', 2, { age_moyen: 0.5, en_panne: 2, en_panne_pct: 100 }), // trop petite
    ],
  };

  test('parc le plus jeune et plus en panne, sans les marques de moins de 5 PC', () => {
    const f = faitsMarquants(comparatif);
    expect(f.plusJeune.nom_marque).toBe('Dell');
    expect(f.plusEnPanne.nom_marque).toBe('HP');
  });

  test('aucune panne : pas de marque « plus en panne »', () => {
    const f = faitsMarquants({ parc: PARC, marques: [stats(1, 'HP', 10), stats(2, 'Dell', 8)] });
    expect(f.plusEnPanne).toBeNull();
    expect(f.assezDeMarques).toBe(true);
  });

  test('sans comparatif', () => {
    expect(faitsMarquants(null)).toMatchObject({ plusJeune: null, plusEnPanne: null, parc: null });
  });
});

describe('DashboardMarque : cartes', () => {
  const comparatif = {
    parc: PARC,
    marques: [
      stats(1, 'HP', 30, { age_moyen: 4.3, en_panne: 3, en_panne_pct: 10 }),
      stats(2, 'Dell', 25, { age_moyen: 2.1, en_panne: 1, en_panne_pct: 4 }),
      stats(3, 'Asus', 5, { age_moyen: 2.8 }),
    ],
  };

  test('deux cartes à côté du bandeau, sans tableau ni carte de stock', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'HP', 30), marque(2, 'Dell', 25), marque(3, 'Asus', 5)]);
    fetchComparatifMarques.mockResolvedValue(comparatif);
    afficher();

    expect(await screen.findByText('Parc le plus jeune')).toBeInTheDocument();
    expect(screen.getByText('2,1 ans en moyenne')).toBeInTheDocument();
    expect(screen.getByText('HP : 4,3 ans · moyenne du parc 3,4 ans')).toBeInTheDocument();
    expect(screen.queryByText('PC en stock')).not.toBeInTheDocument();
    expect(screen.queryByText('Marque la plus fiable')).not.toBeInTheDocument();
    expect(screen.getByText('3 PC sur 30 · 10 %')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Comparatif par marque' })).not.toBeInTheDocument();
  });

  test('erreur des données des cartes : pas de cartes, le graphique reste', async () => {
    fetchMarquesWithCount.mockResolvedValue([marque(1, 'HP', 3)]);
    fetchComparatifMarques.mockRejectedValue(new Error('Comparatif indisponible'));
    afficher();

    expect(await screen.findByText('Marque la plus utilisée')).toBeInTheDocument();
    expect(screen.queryByText('Parc le plus jeune')).not.toBeInTheDocument();
    expect(barres()).toHaveLength(1);
  });
});
