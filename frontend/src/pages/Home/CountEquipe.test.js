import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import CountEquipe, { totauxParLocal, poleDe, estStock, pcsDeLaSelection } from './CountEquipe';
import { fetchCountEquipe, fetchAllMateriels } from '../../services/api';

// Le graphique est remplacé par un relevé de ses options, pour simuler un clic sur une barre
const graphique = vi.hoisted(() => ({ options: null }));
vi.mock('react-apexcharts', () => ({
  default: (props) => {
    graphique.options = props.options;
    return null;
  },
}));
vi.mock('../../services/api', () => ({ fetchCountEquipe: vi.fn(), fetchAllMateriels: vi.fn() }));

// L'API renvoie nombre_equipe en texte (COUNT(*) en BigInt)
const ligne = (equipe, nom_local, n) => ({ equipe, nom_local, nombre_equipe: String(n) });

beforeEach(() => vi.clearAllMocks());

describe('totauxParLocal', () => {
  test('additionne les équipes de chaque local, du plus au moins équipé', () => {
    expect(totauxParLocal([
      ligne('Audit', 'BNI', 3),
      ligne('Paie', 'MADAFIT', 4),
      ligne('Compta', 'BNI', 2),
      ligne('RH', null, 9),
      ligne('Vide', 'Réserve', 0),
      ligne('Juridique', 'Antsirabe', 4),
    ])).toEqual([
      { local: 'BNI', total: 5 },
      { local: 'Antsirabe', total: 4 },
      { local: 'MADAFIT', total: 4 },
      { local: 'Non renseigné', total: 9 },
    ]);
  });

  test('liste vide ou absente', () => {
    expect(totauxParLocal(null)).toEqual([]);
  });
});

describe('poleDe / estStock', () => {
  test('le pôle est la partie avant « / »', () => {
    expect(poleDe('OPTIQUE / Sata')).toBe('OPTIQUE');
    expect(poleDe('EXAULIA /EXPONENS')).toBe('EXAULIA');
    expect(poleDe('JURIDIQUE')).toBe('JURIDIQUE');
    expect(poleDe(null)).toBe('Non renseigné');
  });

  test('Stock reconnu quelle que soit la casse', () => {
    expect(estStock(' Stock ')).toBe(true);
    expect(estStock('STOCK')).toBe(true);
    expect(estStock('Stockage')).toBe(false);
  });
});

describe('CountEquipe', () => {
  const totaux = () => within(screen.getByRole('list', { name: 'Ordinateurs par local' }))
    .getAllByRole('listitem').map(li => li.textContent);
  // « Équipes » est aussi le nom d'un bouton : on cible le libellé de la carte
  const carte = (titre) => screen.getAllByText(titre)
    .find(el => el.classList.contains('count-equipe-stat-label'))
    .closest('.count-equipe-stat-card').textContent;

  test('le Stock est sorti des équipes et le pôle additionne ses équipes', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('OPTIQUE / Sata', 'BNI', 5), ligne('OPTIQUE / Mirado', 'BNI', 3),
      ligne('JURIDIQUE', 'BNI', 6), ligne('Stock', 'RESERVE', 4),
    ]);
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    expect(carte('Disponibles en stock')).toContain('4');
    expect(carte('Équipes')).toBe('Équipes3hors Stock · 14 PC affectés');
    expect(carte('Service le mieux équipé')).toContain('OPTIQUE 8 PC');
    expect(carte('Service le mieux équipé')).toContain('2 équipes : Sata 5 · Mirado 3');

    // L'explication suit le choix et cite un exemple tiré des données
    expect(screen.getByText(/Chaque barre = une équipe/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Par service' }));
    expect(screen.getByText(/Chaque barre = un service/)).toBeInTheDocument();
    expect(screen.getByText('OPTIQUE = Sata + Mirado')).toBeInTheDocument();
  });

  test('un clic sur un local filtre le dashboard, un second clic le retire', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('Audit', 'BNI', 3), ligne('Stock', 'BNI', 2), ligne('Paie', 'MADAFIT', 4),
    ]);
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    const madafit = screen.getByRole('button', { name: /MADAFIT/ });
    fireEvent.click(madafit);
    expect(madafit).toHaveAttribute('aria-pressed', 'true');
    expect(carte('Disponibles en stock')).toContain('Aucun PC en stock');
    expect(carte('Équipes')).toContain('4 PC affectés');
    // Les totaux des autres locaux restent visibles pour pouvoir changer de local
    expect(totaux()).toEqual(['BNI5 PC', 'MADAFIT4 PC']);

    fireEvent.click(madafit);
    expect(screen.getByRole('button', { name: 'Tous' })).toHaveAttribute('aria-pressed', 'true');
    expect(carte('Disponibles en stock')).toContain('2');
  });

  test('affiche le total par local, qui suit la recherche', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('Audit', 'BNI', 3), ligne('Paie', 'MADAFIT', 4), ligne('Compta', 'BNI', 2),
    ]);
    render(<CountEquipe />);

    expect(await screen.findByRole('list', { name: 'Ordinateurs par local' })).toBeInTheDocument();
    expect(totaux()).toEqual(['BNI5 PC', 'MADAFIT4 PC']);

    fireEvent.change(screen.getByRole('textbox', { name: "Rechercher dans l'inventaire" }), { target: { value: 'audit' } });
    expect(totaux()).toEqual(['BNI3 PC']);
  });

  test('aucune donnée : pas de ligne par local', async () => {
    fetchCountEquipe.mockResolvedValue([]);
    render(<CountEquipe />);
    expect(await screen.findByText('Aucune donnée à afficher')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Ordinateurs par local' })).not.toBeInTheDocument();
  });
});

// --- Liste des PC de la barre ou de la ligne cliquée ---
const pc = (id, code_pc, equipe, nom_local, autres = {}) => ({
  id_materiels: id, code_pc, equipe, nom_local, utilisateur: `Util ${id}`, nom_marque: 'DELL', etat_pc: 'Bon', est_vide: false, ...autres,
});

const LIGNES = [
  { equipe: 'AUDIT CPA', nom_local: 'MATURA', nombre_equipe: 2 },
  { equipe: 'AUDIT CPA', nom_local: 'ANTSIRABE', nombre_equipe: 1 },
  { equipe: 'OPTIQUE / Sata', nom_local: 'BNI', nombre_equipe: 1 },
  { equipe: 'OPTIQUE / Mirado', nom_local: 'BNI', nombre_equipe: 1 },
  { equipe: 'Stock', nom_local: 'RESERVE', nombre_equipe: 1 },
  { equipe: 'Non assignée', nom_local: 'Lieu inconnu', nombre_equipe: 1 },
];
const PCS = [
  pc(1, 'PC-10', 'AUDIT CPA', 'MATURA'),
  pc(2, 'PC-2', 'AUDIT CPA', 'MATURA'),
  pc(3, 'PC-3', 'AUDIT CPA', 'ANTSIRABE'),
  pc(4, 'PC-4', 'OPTIQUE / Sata', 'BNI'),
  pc(5, 'PC-5', 'OPTIQUE / Mirado', 'BNI'),
  pc(6, 'PC-6', 'Stock', 'RESERVE'),
  pc(7, 'PC-7', null, 'Non assigné'),
  pc(8, 'PC-8', 'AUDIT CPA', 'MATURA', { est_vide: true }),
];
const codes = (liste) => liste.map((p) => p.code_pc);

describe('pcsDeLaSelection', () => {
  test('une équipe : tous ses locaux, triés par code, sans les fiches « Sans poste »', () => {
    expect(codes(pcsDeLaSelection(PCS, LIGNES, { type: 'equipe', nom: 'AUDIT CPA' }))).toEqual(['PC-2', 'PC-3', 'PC-10']);
  });

  test('une ligne du tableau : l\'équipe dans ce local seulement', () => {
    expect(codes(pcsDeLaSelection(PCS, LIGNES, { type: 'ligne', equipe: 'AUDIT CPA', local: 'ANTSIRABE' }))).toEqual(['PC-3']);
  });

  test('un service réunit ses équipes ; le Stock et « autres » à part', () => {
    expect(codes(pcsDeLaSelection(PCS, LIGNES, { type: 'pole', nom: 'OPTIQUE' }))).toEqual(['PC-4', 'PC-5']);
    expect(codes(pcsDeLaSelection(PCS, LIGNES, { type: 'stock' }))).toEqual(['PC-6']);
    expect(codes(pcsDeLaSelection(PCS, LIGNES, { type: 'autres', mode: 'equipe', noms: ['OPTIQUE / Mirado', 'Non assignée'] })))
      .toEqual(['PC-5', 'PC-7']);
  });

  test('suit les lignes affichées : un local filtré retire les autres PC', () => {
    const bni = LIGNES.filter((l) => l.nom_local === 'MATURA');
    expect(codes(pcsDeLaSelection(PCS, bni, { type: 'equipe', nom: 'AUDIT CPA' }))).toEqual(['PC-2', 'PC-10']);
    expect(pcsDeLaSelection(PCS, LIGNES, null)).toEqual([]);
  });
});

describe('CountEquipe : la carte de droite devient la liste des PC', () => {
  beforeEach(() => {
    graphique.options = null;
    fetchCountEquipe.mockResolvedValue(LIGNES.map((l) => ({ ...l, nombre_equipe: String(l.nombre_equipe) })));
    fetchAllMateriels.mockResolvedValue(PCS);
  });

  test('un clic sur une barre remplace le classement, « Retour au classement » le remet', async () => {
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    act(() => graphique.options.chart.events.dataPointSelection(null, null, { dataPointIndex: 0 }));
    const panneau = await screen.findByRole('region', { name: 'PC de AUDIT CPA' });
    expect(await within(panneau).findByRole('heading', { name: 'AUDIT CPA · 3 PC' })).toBeInTheDocument();
    expect(fetchAllMateriels).toHaveBeenCalledTimes(1);

    // Filtre par local dans la liste
    fireEvent.click(within(panneau).getByRole('button', { name: 'ANTSIRABE · 1' }));
    expect(within(panneau).getAllByRole('row')).toHaveLength(2);
    expect(within(panneau).getByRole('cell', { name: 'PC-3' })).toBeInTheDocument();

    fireEvent.click(within(panneau).getByRole('button', { name: 'Retour au classement' }));
    expect(screen.queryByRole('region', { name: 'PC de AUDIT CPA' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Ordinateurs/ })).toBeInTheDocument();
  });

  test('le nom d\'équipe du tableau ouvre l\'équipe dans ce local', async () => {
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    fireEvent.click(screen.getByRole('button', { name: 'OPTIQUE / Sata' }));
    const panneau = await screen.findByRole('region', { name: 'PC de OPTIQUE / Sata · BNI' });
    expect(await within(panneau).findByRole('cell', { name: 'PC-4' })).toBeInTheDocument();
    expect(within(panneau).getAllByRole('row')).toHaveLength(2);
  });

  test('le menu ouvre une barre au clavier, par exemple le Stock', async () => {
    render(<CountEquipe />);
    const menu = await screen.findByRole('combobox', { name: /ou choisissez/ });

    fireEvent.change(menu, { target: { value: 'stock' } });
    const panneau = await screen.findByRole('region', { name: 'PC de Stock (non affecté)' });
    expect(await within(panneau).findByRole('cell', { name: 'PC-6' })).toBeInTheDocument();
  });
});
