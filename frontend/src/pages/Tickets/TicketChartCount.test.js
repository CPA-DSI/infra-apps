import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TicketChartCount, {
  calculateTicketStats, calculatePercentages, buildMonthlySeries, buildPriorityMatrix,
  buildResolutionDelays, formatDelay,
} from './TicketChartCount';
import { getTickets } from '../../services/api';

vi.mock('react-apexcharts', () => ({
  default: ({ type, series }) => <div data-testid={`chart-${type}`} data-series={JSON.stringify(series)} />,
}));
vi.mock('react-data-table-component', () => ({
  default: ({ data }) => <div data-testid="table">{data.length} lignes</div>,
}));
vi.mock('../../services/api', () => ({ getTickets: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('calculateTicketStats', () => {
  test('compte par statut et exclut les statuts inconnus du total', () => {
    const stats = calculateTicketStats([
      { statut: 'NOUVEAU' }, { statut: 'NOUVEAU' }, { statut: 'FERME' }, { statut: 'INCONNU' },
    ]);
    expect(stats).toEqual({ NOUVEAU: 2, EN_COURS: 0, RESOLU: 0, FERME: 1, total: 3 });
  });
});

describe('calculatePercentages', () => {
  test('la somme vaut toujours 100', () => {
    const p = calculatePercentages({ NOUVEAU: 1, EN_COURS: 1, RESOLU: 1, FERME: 0, total: 3 });
    expect(p.NOUVEAU + p.EN_COURS + p.RESOLU + p.FERME).toBe(100);
  });

  test('tout à zéro sans ticket', () => {
    expect(calculatePercentages({ NOUVEAU: 0, EN_COURS: 0, RESOLU: 0, FERME: 0, total: 0 }))
      .toEqual({ NOUVEAU: 0, EN_COURS: 0, RESOLU: 0, FERME: 0 });
  });
});

describe('buildMonthlySeries', () => {
  const now = new Date(2026, 10, 15); // novembre 2026

  test('12 mois, du plus ancien au mois courant', () => {
    const { categories, created } = buildMonthlySeries([], now);
    expect(categories).toHaveLength(12);
    expect(categories[11]).toBe(new Date(2026, 10, 1).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }));
    expect(created).toEqual(new Array(12).fill(0));
  });

  test('range créés et traités dans leur mois, ignore les dates hors période', () => {
    const { created, resolved } = buildMonthlySeries([
      { statut: 'NOUVEAU', dateCreation: new Date(2026, 10, 3) },
      { statut: 'RESOLU', dateCreation: new Date(2026, 9, 1), dateMaj: new Date(2026, 10, 2) },
      { statut: 'FERME', dateCreation: new Date(2026, 9, 5), dateMaj: new Date(2026, 10, 20),
        fermeture: { dateFermeture: new Date(2026, 9, 28) } },
      { statut: 'EN_COURS', dateCreation: new Date(2025, 0, 1) },
      { statut: 'NOUVEAU', dateCreation: null },
    ], now);
    expect(created[11]).toBe(1);
    expect(created[10]).toBe(2);
    expect(created.reduce((a, b) => a + b, 0)).toBe(3);
    // date de fermeture prioritaire sur la date de mise à jour
    expect(resolved[10]).toBe(1);
    expect(resolved[11]).toBe(1);
  });
});

describe('buildPriorityMatrix', () => {
  test('une série par statut, une ligne par priorité (urgente en premier)', () => {
    const { categories, series } = buildPriorityMatrix([
      { statut: 'NOUVEAU', priorite: 'URGENTE' },
      { statut: 'NOUVEAU', priorite: 'URGENTE' },
      { statut: 'EN_COURS', priorite: 'BASSE' },
      { statut: 'RESOLU', priorite: 'INCONNUE' },
    ]);
    expect(categories).toEqual(['Urgente', 'Haute', 'Moyenne', 'Basse']);
    expect(series.map(s => s.name)).toEqual(['Nouveau', 'En cours', 'Résolu', 'Fermé']);
    expect(series[0].data).toEqual([2, 0, 0, 0]);
    expect(series[1].data).toEqual([0, 0, 0, 1]);
    expect(series[2].data).toEqual([0, 0, 0, 0]);
  });
});

describe('buildResolutionDelays', () => {
  test('moyenne en heures par priorité, tickets sans fermeture ignorés', () => {
    const created = new Date(2026, 10, 1, 8, 0);
    const after = (h) => new Date(created.getTime() + h * 3600000);
    const { averages, counts } = buildResolutionDelays([
      { priorite: 'URGENTE', dateCreation: created, fermeture: { dateFermeture: after(2) } },
      { priorite: 'URGENTE', dateCreation: created, fermeture: { dateFermeture: after(4) } },
      { priorite: 'BASSE', dateCreation: created, fermeture: { dateFermeture: after(50) } },
      { priorite: 'HAUTE', dateCreation: created, fermeture: null },
      { priorite: 'HAUTE', dateCreation: after(5), fermeture: { dateFermeture: created } }, // incohérent
    ]);
    expect(averages).toEqual([3, 0, 0, 50]);
    expect(counts).toEqual([2, 0, 0, 1]);
  });
});

describe('formatDelay', () => {
  test.each([
    [0, '0 h'], [0.5, '30 min'], [5, '5 h'], [24, '1 j'], [51, '2 j 3 h'],
  ])('%s h => %s', (hours, expected) => {
    expect(formatDelay(hours)).toBe(expected);
  });
});

describe('TicketChartCount', () => {
  test('affiche le délai de résolution quand des tickets sont fermés', async () => {
    getTickets.mockResolvedValue([
      { idTicket: 1, statut: 'RESOLU', priorite: 'HAUTE', dateCreation: '2026-11-01T08:00:00Z',
        fermeture: { dateFermeture: '2026-11-01T14:00:00Z' } },
    ]);
    render(<TicketChartCount />);

    await screen.findByTestId('table');
    const [, delay] = screen.getAllByTestId('chart-bar');
    expect(JSON.parse(delay.dataset.series)).toEqual([{ name: 'Délai moyen', data: [0, 6, 0, 0] }]);
  });

  test('affiche les cartes, le tableau et les deux graphiques', async () => {
    getTickets.mockResolvedValue([
      { idTicket: 1, statut: 'NOUVEAU', priorite: 'HAUTE', dateCreation: new Date().toISOString() },
      { idTicket: 2, statut: 'RESOLU', priorite: 'BASSE', dateCreation: new Date().toISOString() },
    ]);
    render(<TicketChartCount />);

    expect(await screen.findByTestId('table')).toHaveTextContent('2 lignes');
    expect(screen.getByTestId('chart-line')).toBeInTheDocument();
    // statuts par priorité ; aucun ticket fermé => pas de graphique de délai
    expect(screen.getAllByTestId('chart-bar')).toHaveLength(1);
    expect(screen.getByText('Aucun ticket résolu pour le moment.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('figure', { name: 'Nouveau: 1 tickets (50%)' })).toBeInTheDocument());
  });

  test("sans ticket : message dédié et pas de graphique", async () => {
    getTickets.mockResolvedValue([]);
    render(<TicketChartCount />);

    expect(await screen.findByText('Aucun ticket pour le moment')).toBeInTheDocument();
    expect(screen.queryByTestId('chart-line')).not.toBeInTheDocument();
  });

  test('erreur puis nouvel essai', async () => {
    getTickets.mockRejectedValueOnce(new Error('Serveur indisponible')).mockResolvedValueOnce([]);
    render(<TicketChartCount />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Serveur indisponible');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Aucun ticket pour le moment')).toBeInTheDocument();
  });

  test("ignore la réponse d'une requête dépassée", async () => {
    let resolveFirst;
    getTickets
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce([{ idTicket: 2, statut: 'NOUVEAU', priorite: 'BASSE' }]);
    render(<TicketChartCount />);

    fireEvent.click(screen.getByRole('button', { name: 'Actualiser les statistiques' }));
    expect(await screen.findByTestId('table')).toHaveTextContent('1 lignes');

    resolveFirst([]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId('table')).toHaveTextContent('1 lignes');
  });
});
