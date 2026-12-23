import React from 'react';
import { render, screen } from '@testing-library/react';
import DashboardHistoriqueChart, { alerteReception, computeTrend, stockPeriode, stockFinDeMois } from './DashboardHistoriqueChart';
import { fetchAllMouvements, fetchAnneesDisponibles, fetchDerniereEntree, fetchStockDebut } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({
  fetchAllMouvements: vi.fn(),
  fetchAnneesDisponibles: vi.fn(),
  fetchDerniereEntree: vi.fn(),
  fetchStockDebut: vi.fn(),
}));

const ANNEE = new Date().getFullYear();
const mois = (valeurs) => Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, total_entrees: 0, total_sorties: 0, total_ajustements: 0, total_corrections: 0, ...valeurs[i] }));

beforeEach(() => {
  vi.clearAllMocks();
  fetchAnneesDisponibles.mockResolvedValue({ minYear: ANNEE - 1, maxYear: ANNEE });
  fetchStockDebut.mockResolvedValue({ stock_debut: 1319, stock_actuel: 122 });
  fetchAllMouvements.mockImplementation(async (annee) => (annee === ANNEE
    ? mois({ 0: { total_sorties: 57, total_ajustements: 25 } })
    : mois({ 0: { total_entrees: 100, total_sorties: 40 } })));
});

describe('alerteReception', () => {
  const aujourdHui = new Date(2026, 11, 21);
  it('signale plus de 60 jours sans réception, pour l\'année de la réception et après', () => {
    expect(alerteReception('2025-07-24', 2026, aujourdHui)).toMatchObject({ jours: 515 });
    expect(alerteReception('2025-07-24', 2025, aujourdHui)).not.toBeNull();
    expect(alerteReception('2025-07-24', 2024, aujourdHui)).toBeNull();
  });
  it('rien sous le seuil ni tant que la date n\'est pas chargée ; aucune réception : alerte', () => {
    expect(alerteReception('2026-11-01', 2026, aujourdHui)).toBeNull();
    expect(alerteReception(undefined, 2026, aujourdHui)).toBeNull();
    expect(alerteReception(null, 2026, aujourdHui)).toEqual({ date: null, jours: null });
  });
});

test('Bilan : ajustements automatiques hors entrées, alerte réception ancienne', async () => {
  fetchDerniereEntree.mockResolvedValue('2025-07-24');
  render(<DashboardHistoriqueChart />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Aucune réception enregistrée depuis le 24/07/2025');
  expect(screen.getByText(/25 unités d'ajustements automatiques/)).toBeInTheDocument();
  // Solde : 0 entrée − 57 sorties (les 25 unités d'ajustement ne comptent pas)
  expect(screen.getByText('-57')).toBeInTheDocument();
});

test('Bilan : pas d\'alerte quand une réception est récente', async () => {
  const hier = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  fetchDerniereEntree.mockResolvedValue(hier);
  render(<DashboardHistoriqueChart />);
  expect(await screen.findByText(/unités d'ajustements automatiques/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Bilan : corrections de stock hors sorties et hors solde', async () => {
  fetchDerniereEntree.mockResolvedValue(new Date().toISOString().slice(0, 10));
  fetchAllMouvements.mockImplementation(async (annee) => (annee === ANNEE
    ? mois({ 0: { total_entrees: 60, total_sorties: 40, total_corrections: 900 } })
    : mois({ 0: { total_entrees: 100, total_sorties: 40 } })));
  render(<DashboardHistoriqueChart />);
  expect(await screen.findByText(/900 unités retirées par des corrections de stock/)).toBeInTheDocument();
  // Solde : 60 entrées − 40 sorties (les 900 unités corrigées ne comptent pas)
  expect(screen.getByText('20')).toBeInTheDocument();
});

describe('computeTrend', () => {
  it('pas de pourcentage quand le solde change de signe', () => {
    expect(computeTrend(-1197, 817)).toBeNull();
    expect(computeTrend(50, -20)).toBeNull();
  });
  it('variation habituelle sinon, dénominateur en valeur absolue', () => {
    expect(computeTrend(150, 100)).toBe(50);
    expect(computeTrend(-224, -564)).toBeCloseTo(60.28, 1);
    expect(computeTrend(0, 0)).toBe(0);
    expect(computeTrend(10, 0)).toBeNull();
  });
});

test('Variation du stock : stock en début et fin de période, couleur neutre si négative', async () => {
  fetchDerniereEntree.mockResolvedValue(new Date().toISOString().slice(0, 10));
  const { container } = render(<DashboardHistoriqueChart />);
  // 1 319 + 0 entrée + 25 ajustements − 57 sorties = 1 287 ; les 25 sont hors bilan
  expect(await screen.findByText(/Stock : 1\s319 → 1\s287 unités \(dont \+25 de corrections\)/)).toBeInTheDocument();
  expect(screen.getByText('Variation du stock')).toBeInTheDocument();
  expect(container.querySelector('.dhc-stat-card.neutral')).not.toBeNull();
});

test('Variation du stock : sans stock au 1er janvier, pas de ligne Stock', async () => {
  fetchDerniereEntree.mockResolvedValue(new Date().toISOString().slice(0, 10));
  fetchStockDebut.mockRejectedValue(new Error('indisponible'));
  render(<DashboardHistoriqueChart />);
  expect(await screen.findByText('Variation du stock')).toBeInTheDocument();
  expect(screen.queryByText(/^Stock :/)).not.toBeInTheDocument();
});

describe('stockPeriode', () => {
  const m = (v) => Array.from({ length: 12 }, (_, i) => v[i] || 0);
  const mensuel = { entrees: m({ 0: 100, 3: 50 }), ajustements: m({ 1: 5 }), sorties: m({ 0: 30, 6: 40 }), corrections: m({ 11: 900 }) };
  it('cumule les mois avant la période puis ceux de la période', () => {
    expect(stockPeriode(1000, mensuel, 0, 11)).toEqual({ debut: 1000, fin: 1000 + 100 + 5 + 50 - 30 - 40 - 900 });
    expect(stockPeriode(1000, mensuel, 3, 5)).toEqual({ debut: 1075, fin: 1125 });
  });
  it('null si le stock au 1er janvier est inconnu', () => {
    expect(stockPeriode(null, mensuel, 0, 11)).toBeNull();
  });
});

test('Variation du stock : les corrections expliquent l\'écart avec le stock de fin', async () => {
  fetchDerniereEntree.mockResolvedValue(new Date().toISOString().slice(0, 10));
  fetchAllMouvements.mockImplementation(async (annee) => (annee === ANNEE
    ? mois({ 0: { total_entrees: 2259, total_sorties: 2417, total_corrections: 1039 } })
    : mois({ 0: { total_entrees: 100, total_sorties: 40 } })));
  render(<DashboardHistoriqueChart />);
  const ligne = await screen.findByText(/Stock : 1\s319 → 122 unités \(dont −1\s039 de corrections\)/);
  expect(ligne).toHaveAttribute('title', expect.stringMatching(/1\s319 − 1\s197 = 122/));
});

test('Carte Stock actuel : stock du jour et stock au 1er janvier, absente si indisponible', async () => {
  fetchDerniereEntree.mockResolvedValue(new Date().toISOString().slice(0, 10));
  const { unmount, container } = render(<DashboardHistoriqueChart />);
  expect(await screen.findByText('Stock actuel')).toBeInTheDocument();
  expect(screen.getByText('122')).toBeInTheDocument();
  expect(screen.getByText(`Au 01/01/${ANNEE} :`)).toBeInTheDocument();
  expect(container.querySelectorAll('.dhc-stat-card')).toHaveLength(4);
  unmount();
  fetchStockDebut.mockRejectedValue(new Error('indisponible'));
  const second = render(<DashboardHistoriqueChart />);
  expect(await screen.findByText('Variation du stock')).toBeInTheDocument();
  expect(screen.queryByText('Stock actuel')).not.toBeInTheDocument();
  expect(second.container.querySelectorAll('.dhc-stat-card')).toHaveLength(3);
});

describe('stockFinDeMois', () => {
  const m = (v) => Array.from({ length: 12 }, (_, i) => v[i] || 0);
  const mensuel = { entrees: m({ 0: 10 }), ajustements: m({}), sorties: m({ 1: 4 }), corrections: m({ 2: 1 }) };
  it('stock à la fin de chaque mois, arrêté au dernier mois demandé', () => {
    expect(stockFinDeMois(100, mensuel, 2)).toEqual([110, 106, 105]);
    expect(stockFinDeMois(null, mensuel)).toBeNull();
  });
});
