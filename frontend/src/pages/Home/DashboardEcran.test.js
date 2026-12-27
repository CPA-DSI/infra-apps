import React from 'react';
import { render, screen, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EcranChart, { ecransDeLaLigne } from './DashboardEcran';
import { fetchEcranStats } from '../../services/api';

// Le graphique est remplacé par un relevé de ses options, pour simuler un clic sur une barre
const graphique = vi.hoisted(() => ({ options: null }));
vi.mock('react-apexcharts', () => ({
  default: (props) => {
    if (props.type === 'bar') graphique.options = props.options;
    return null;
  },
}));
vi.mock('../../services/api', () => ({ fetchEcranStats: vi.fn() }));

const ecran = (id, modele, statut, pc = {}) => ({
  id_ecran: id, code_ecran: `ECR-${String(id).padStart(3, '0')}`, ecran: modele, statut,
  code_pc: null, utilisateur: null, equipe: null, nom_local: null, ...pc,
});

const ROWS = [
  ecran(10, 'DELL', 'AFFECTE', { code_pc: 'PC-1', utilisateur: 'Alice', equipe: 'Audit', nom_local: 'Bureau 2' }),
  ecran(2, 'DELL', 'EN_STOCK'),
  ecran(3, 'DELL', 'AFFECTE', { code_pc: 'PC-2', utilisateur: 'Bob', equipe: 'Paie' }),
  ecran(4, 'HP', 'EN_REPARATION'),
  ecran(5, 'HP', 'STATUT_INCONNU'),
];

beforeEach(() => {
  vi.clearAllMocks();
  graphique.options = null;
  fetchEcranStats.mockResolvedValue(ROWS);
});

describe('ecransDeLaLigne', () => {
  it('garde les écrans des marques de la ligne, triés par code', () => {
    const codes = ecransDeLaLigne(ROWS, { noms: ['DELL'] }).map(e => e.code_ecran);
    expect(codes).toEqual(['ECR-002', 'ECR-003', 'ECR-010']);
  });

  it('filtre par statut ; un statut inconnu compte comme affecté', () => {
    expect(ecransDeLaLigne(ROWS, { noms: ['DELL'] }, 'EN_STOCK').map(e => e.id_ecran)).toEqual([2]);
    expect(ecransDeLaLigne(ROWS, { noms: ['HP'] }, 'AFFECTE').map(e => e.id_ecran)).toEqual([5]);
  });

  it('une ligne « autres » réunit plusieurs marques ; sans ligne, rien', () => {
    expect(ecransDeLaLigne(ROWS, { noms: ['DELL', 'HP'] })).toHaveLength(5);
    expect(ecransDeLaLigne(ROWS, null)).toEqual([]);
  });
});

test('un clic sur une barre ouvre le panneau des écrans, un second clic le referme', async () => {
  render(<EcranChart />);
  await screen.findByText('Cliquez sur une barre pour voir ses écrans');
  expect(screen.queryByRole('region', { name: 'Écrans de DELL' })).not.toBeInTheDocument();

  const cliquerBarre = (index) => act(() => {
    graphique.options.chart.events.dataPointSelection(null, null, { dataPointIndex: index });
  });

  cliquerBarre(0);
  const panneau = screen.getByRole('region', { name: 'Écrans de DELL' });
  expect(within(panneau).getByRole('heading', { name: 'DELL · 3 écrans' })).toBeInTheDocument();
  const lignes = within(panneau).getAllByRole('row').slice(1);
  expect(lignes.map(l => l.cells[0].textContent)).toEqual(['ECR-002', 'ECR-003', 'ECR-010']);
  expect(within(panneau).getByRole('cell', { name: 'Alice' })).toBeInTheDocument();
  expect(within(panneau).getByRole('cell', { name: 'Bureau 2' })).toBeInTheDocument();

  cliquerBarre(0);
  expect(screen.queryByRole('region', { name: 'Écrans de DELL' })).not.toBeInTheDocument();
});

test('le menu ouvre le panneau au clavier, les filtres de statut et le bouton fermer marchent', async () => {

  render(<EcranChart />);
  const menu = await screen.findByRole('combobox', { name: /ou choisissez/ });

  await userEvent.selectOptions(menu, 'DELL');
  const panneau = screen.getByRole('region', { name: 'Écrans de DELL' });

  await userEvent.click(within(panneau).getByRole('button', { name: 'En stock · 1' }));
  expect(within(panneau).getAllByRole('row')).toHaveLength(2);
  expect(within(panneau).getByRole('cell', { name: 'ECR-002' })).toBeInTheDocument();

  await userEvent.click(within(panneau).getByRole('button', { name: 'En réparation · 0' }));
  expect(within(panneau).getByText('Aucun écran avec ce statut.')).toBeInTheDocument();

  await userEvent.click(within(panneau).getByRole('button', { name: 'Fermer la liste des écrans' }));
  expect(screen.queryByRole('region', { name: 'Écrans de DELL' })).not.toBeInTheDocument();
  expect(menu).toHaveValue('');
});
