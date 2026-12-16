import React from 'react';
import dayjs from 'dayjs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Support from './Support';
import { PERIODES, bornesPeriode, resumeResolus, serieTickets } from './statsSupport';
import { getInterventions, getTickets } from '../../services/api';

vi.mock('./DashboardInterventions', () => ({ default: () => <p>Détail des interventions</p> }));
vi.mock('../../services/api', () => ({ getTickets: vi.fn(), getInterventions: vi.fn() }));

const mercredi = dayjs('2026-12-16T10:00:00');
const periode = (cle) => PERIODES.find((p) => p.cle === cle);
const resolu = (creation, fermeture, resoluDansDelai, priorite = 'HAUTE') => ({
  statut: 'RESOLU', priorite, dateCreation: creation, fermeture: { dateFermeture: fermeture }, resoluDansDelai,
});
const jour = (d) => d.format('YYYY-MM-DD');

const TICKETS = [
  resolu('2026-12-14T08:00:00', '2026-12-15T10:00:00', true), // 26 h
  resolu('2026-12-14T08:00:00', '2026-12-14T10:00:00', false, 'URGENTE'), // 2 h
  resolu('2026-11-02T08:00:00', '2026-11-02T18:00:00', true), // période précédente : 10 h
  { statut: 'EN_COURS', priorite: 'BASSE', dateCreation: '2026-12-01T08:00:00', dateLimite: '2026-12-08T08:00:00', fermeture: null },
];

describe('calculs', () => {
  test('la période commence un lundi et se compare au même avancement', () => {
    const b = bornesPeriode(periode('3-mois'), mercredi);
    expect([b.debut, b.fin, b.precedente.debut, b.precedente.fin].map(jour)).toEqual(['2026-09-21', '2026-12-16', '2026-06-22', '2026-09-16']);
    const an = bornesPeriode(periode('12-mois'), mercredi);
    expect([an.debut, an.precedente.debut, an.precedente.fin].map(jour)).toEqual(['2026-01-01', '2025-01-01', '2025-12-16']);
  });

  test('résolus à temps et délai moyen ; null sans ticket résolu', () => {
    const b = bornesPeriode(periode('4-semaines'), mercredi);
    expect(resumeResolus(TICKETS, b)).toMatchObject({ total: 2, aTemps: 1, pourcentage: 50, delaiMoyen: 14 * 3600 * 1000 });
    expect(resumeResolus([], b)).toMatchObject({ pourcentage: null, delaiMoyen: null });
  });

  test('série par semaine et par mois', () => {
    const semaines = serieTickets(TICKETS, periode('4-semaines'), mercredi);
    expect(semaines.map(({ crees, resolus }) => [crees, resolus])).toEqual([[0, 0], [1, 0], [0, 0], [2, 2]]);
    expect(semaines[3].nom).toBe('Semaine du 14 décembre');
    const mois = serieTickets(TICKETS, periode('12-mois'), mercredi);
    expect(mois).toHaveLength(12);
    expect(mois[10]).toMatchObject({ nom: 'novembre 2026', crees: 1, resolus: 1 });
  });
});

describe('affichage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: mercredi.toDate() });
    vi.clearAllMocks();
    getTickets.mockResolvedValue(TICKETS);
    getInterventions.mockImplementation(async ({ debut }) => ({
      stats: debut === '2026-11-23' ? { utilisateurs_bloques: 2, temps_bloque: 55 } : { utilisateurs_bloques: 1, temps_bloque: 90 },
    }));
  });
  afterEach(() => vi.useRealTimers());

  const afficher = (url = '/Home?onglet=support') => render(<MemoryRouter initialEntries={[url]}><Support /></MemoryRouter>);
  const carte = (libelle) => within(screen.getByText(libelle).closest('.sup-chiffre'));

  test('chiffres clés comparés à la période précédente', async () => {
    afficher();
    await screen.findByText('Résolus à temps');
    expect(carte('Résolus à temps').getByText('50 %')).toBeInTheDocument();
    expect(screen.getByText('Résolus à temps').closest('li')).toHaveTextContent('Baisse de 50 points, 100 % avant');
    expect(screen.getByText('Délai moyen de résolution').closest('li')).toHaveTextContent('14 h▲Hausse de 4 h, 10 h avant');
    expect(carte('Tickets ouverts').getByRole('link', { name: 'dont 1 hors délai' })).toHaveAttribute('href', '/Tickets?suivi=EN_RETARD');
    await waitFor(() => expect(screen.getByText('Utilisateurs bloqués').closest('li')).toHaveTextContent('2Pendant 55 min, 1 h 30 avant'));
    expect(screen.getByRole('link', { name: 'Utilisateurs bloqués' })).toHaveAttribute('href', '/HistoriqueInterventions?debut=2026-11-23&fin=2026-12-16&bloque=1');
  });

  test('la période choisie change la série et les blocages demandés', async () => {
    afficher();
    expect(await screen.findByText('Tickets par semaine')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '12 mois' }));
    expect(await screen.findByText('Tickets par mois')).toBeInTheDocument();
    expect(getInterventions).toHaveBeenLastCalledWith({ debut: '2025-01-01', fin: '2025-12-16', bloque: true });
    expect(getTickets).toHaveBeenCalledTimes(1);
  });

  test('les blocages en échec ne masquent pas les tickets', async () => {
    getInterventions.mockRejectedValue(new Error('panne'));
    afficher();
    expect(await screen.findByText('Données indisponibles')).toBeInTheDocument();
    expect(screen.getByText('Résolus à temps')).toBeInTheDocument();
  });

  test('tickets illisibles : message d\'erreur', async () => {
    getTickets.mockRejectedValue(new Error('Serveur injoignable'));
    afficher();
    expect(await screen.findByRole('alert')).toHaveTextContent('Serveur injoignable');
  });

  test('la vue Interventions garde le tableau de bord détaillé', () => {
    afficher();
    fireEvent.click(screen.getByRole('button', { name: 'Interventions' }));
    expect(screen.getByText('Détail des interventions')).toBeInTheDocument();
  });
});
