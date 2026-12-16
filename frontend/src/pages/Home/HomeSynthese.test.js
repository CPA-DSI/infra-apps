import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomeSynthese from './HomeSynthese';
import { fetchDocuments, fetchEtatParc, fetchProduits, getDailyEmailConfig, getMonthlyEmailConfig, getTickets, getWeeklyEmailConfig } from '../../services/api';

vi.mock('../../services/api', () => ({
  getTickets: vi.fn(), fetchEtatParc: vi.fn(), fetchProduits: vi.fn(), fetchDocuments: vi.fn(),
  getDailyEmailConfig: vi.fn(), getWeeklyEmailConfig: vi.fn(), getMonthlyEmailConfig: vi.fn(),
}));

const dans = (heures) => new Date(Date.now() + heures * 3600 * 1000).toISOString();
const ticket = (id, heures, extra = {}) => ({
  idTicket: id, titre: `Ticket ${id}`, statut: 'EN_COURS', priorite: 'HAUTE', dateLimite: dans(heures), idAssigne: 1, nomDemandeur: `Demandeur ${id}`, ...extra,
});

const afficher = async () => {
  render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
  await screen.findByText('À traiter en premier');
};

const viderBase = () => {
  [getTickets, fetchProduits, fetchDocuments].forEach((f) => f.mockResolvedValue([]));
  fetchEtatParc.mockResolvedValue({ postes: [] });
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  getDailyEmailConfig.mockResolvedValue({ email_exp: '', hasPassword: false });
  getWeeklyEmailConfig.mockResolvedValue({ email_exp: 'dsi@exemple.fr', hasPassword: true });
  getMonthlyEmailConfig.mockResolvedValue({ email_exp: '', hasPassword: false });
  getTickets.mockResolvedValue([
    ticket(1, 30), ticket(2, -50), ticket(3, -3, { statut: 'NOUVEAU', idAssigne: null }), ticket(4, -90, { statut: 'RESOLU' }),
  ]);
  fetchEtatParc.mockResolvedValue({ postes: [
    { id_materiels: 7, code_pc: 'PC-7', utilisateur: 'Alice', priorite: 'remplacer' },
    { id_materiels: 8, code_pc: 'PC-8', utilisateur: 'Bob', priorite: 'migrer_win11' },
  ] });
  fetchProduits.mockResolvedValue([
    { id_produit: 1, nom_produit: 'Souris', quantite_en_stock: 0, seuil_alerte: 3 },
    { id_produit: 2, nom_produit: 'Câble', quantite_en_stock: 50, seuil_alerte: 3 },
    { id_produit: 3, nom_produit: 'Sans seuil', quantite_en_stock: 0, seuil_alerte: null },
  ]);
  fetchDocuments.mockResolvedValue([{ id: 1, nom_fichier: 'Contrat', date_echeance: null }]);
});

test('indicateurs, et tickets ouverts du plus en retard au moins urgent', async () => {
  await afficher();
  expect(screen.getByRole('link', { name: '2 tickets hors délai' })).toHaveAttribute('href', '/Tickets?suivi=EN_RETARD');
  expect(screen.getByRole('link', { name: '1 nouveau ticket' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '1 PC à remplacer' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '1 produit à commander' })).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: /^Ticket \d/ }).map((l) => l.textContent)).toEqual(['Ticket 2', 'Ticket 3', 'Ticket 1']);
  expect(screen.getByText('épuisé, seuil 3')).toBeInTheDocument();
  expect(screen.getByText('Aucune échéance sous 60 jours.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'PC-8' })).toHaveAttribute('href', '/m/PC-8');
});

test('une source en panne n\'efface pas les autres', async () => {
  fetchProduits.mockRejectedValue(new Error('panne'));
  await afficher();
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '— produit à commander' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '2 tickets hors délai' })).toBeInTheDocument();
});

test('base vide : la mise en route remplace les indicateurs', async () => {
  viderBase();
  getWeeklyEmailConfig.mockResolvedValue({ email_exp: 'dsi@exemple.fr', hasPassword: false });
  render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
  expect(await screen.findByText('1 étape faite sur 5')).toBeInTheDocument();
  expect(screen.queryByText('À traiter en premier')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Importer : Importer les matériels' })).toHaveAttribute('href', '/Materiels?importer=1');
  expect(screen.getByRole('link', { name: 'Importer : Importer le stock' })).toHaveAttribute('href', '/Mouvements?importer=1');
  expect(await screen.findByRole('link', { name: /^Configurer/ })).toHaveAttribute('href', '/EmailHome');
  // Pas d'étiquette sans PC, et pas de masquage tant que la base est vide
  expect(screen.queryByRole('link', { name: /^Imprimer/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Masquer/ })).not.toBeInTheDocument();
});

test('étapes cochées d\'après les données ; la dernière, confirmée, fait disparaître la mise en route', async () => {
  await afficher();
  expect(await screen.findByText('4 étapes faites sur 5')).toBeInTheDocument();
  expect(screen.queryByText('Importer les matériels')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /c'est fait/ }));
  expect(screen.queryByText('Mise en route')).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('mise-en-route'))).toEqual({ etiquettes: true });
});

test('mise en route masquée : le choix est gardé', async () => {
  localStorage.setItem('mise-en-route', JSON.stringify({ masquee: true }));
  await afficher();
  expect(screen.queryByText('Mise en route')).not.toBeInTheDocument();
  expect(getDailyEmailConfig).not.toHaveBeenCalled();
});

test('un indicateur à zéro s\'écrit « Aucun », et l\'heure de mise à jour est affichée', async () => {
  getTickets.mockResolvedValue([]);
  await afficher();
  expect(screen.getByRole('link', { name: 'Aucun ticket hors délai' })).toBeInTheDocument();
  expect(screen.getByText(/mis à jour à \d{2}:\d{2}/)).toBeInTheDocument();
});

test('actualisation toutes les 5 minutes, sauf onglet caché', async () => {
  vi.useFakeTimers();
  const cache = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  try {
    render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
    const passer = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
    await passer(0);
    expect(getTickets).toHaveBeenCalledTimes(1);
    await passer(5 * 60 * 1000);
    expect(getTickets).toHaveBeenCalledTimes(2);
    cache.mockReturnValue(true);
    await passer(10 * 60 * 1000);
    expect(getTickets).toHaveBeenCalledTimes(2);
    cache.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(getTickets).toHaveBeenCalledTimes(3);
  } finally {
    cache.mockRestore();
    vi.useRealTimers();
  }
});
