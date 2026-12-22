import React from 'react';
import { render, screen } from '@testing-library/react';
import DashboardHistoriqueChart, { alerteReception, computeTrend } from './DashboardHistoriqueChart';
import { fetchAllMouvements, fetchAnneesDisponibles, fetchDerniereEntree } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({
  fetchAllMouvements: vi.fn(),
  fetchAnneesDisponibles: vi.fn(),
  fetchDerniereEntree: vi.fn(),
}));

const ANNEE = new Date().getFullYear();
const mois = (valeurs) => Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, total_entrees: 0, total_sorties: 0, total_ajustements: 0, total_corrections: 0, ...valeurs[i] }));

beforeEach(() => {
  vi.clearAllMocks();
  fetchAnneesDisponibles.mockResolvedValue({ minYear: ANNEE - 1, maxYear: ANNEE });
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
