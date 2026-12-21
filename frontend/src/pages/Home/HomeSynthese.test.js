import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomeSynthese from './HomeSynthese';
import { assignTicket, closeTicket, fetchDocuments, fetchEtatParc, fetchProduits, fetchTechnicians, getDailyEmailConfig, getMonthlyEmailConfig, getTickets, getWeeklyEmailConfig } from '../../services/api';

vi.mock('../../utils/swal', () => ({ notify: vi.fn() }));
vi.mock('sweetalert2', () => ({ default: { fire: vi.fn(), showValidationMessage: vi.fn() } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'IT_ADMIN', id_n: 10 } }) }));
vi.mock('../../services/api', () => ({
  assignTicket: vi.fn(), closeTicket: vi.fn(), fetchTechnicians: vi.fn(),
  getTickets: vi.fn(), fetchEtatParc: vi.fn(), fetchProduits: vi.fn(), fetchDocuments: vi.fn(),
  getDailyEmailConfig: vi.fn(), getWeeklyEmailConfig: vi.fn(), getMonthlyEmailConfig: vi.fn(),
}));

const dans = (heures) => new Date(Date.now() + heures * 3600 * 1000).toISOString();
const ticket = (id, heures, extra = {}) => ({
  idTicket: id, titre: `Ticket ${id}`, statut: 'EN_COURS', priorite: 'HAUTE', dateLimite: dans(heures), idAssigne: 1, nomDemandeur: `Demandeur ${id}`, description: `Panne ${id}`, ...extra,
});

const titres = () => screen.getAllByRole('link', { name: /^Ticket \d/ }).map((l) => l.textContent);

const afficher = async () => {
  render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
  await screen.findByText('À traiter en premier');
};

const viderBase = () => {
  [getTickets, fetchProduits, fetchDocuments].forEach((f) => f.mockResolvedValue([]));
  fetchEtatParc.mockResolvedValue({ postes: [] });
};

// Mercredi à 10 h : « aujourd'hui » ne dépend pas de l'heure des tests
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16, 10) });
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

test('titre, indicateurs et tickets ouverts du plus en retard au moins urgent', async () => {
  getTickets.mockResolvedValue([
    ticket(1, 30), ticket(2, -50), ticket(3, -3, { statut: 'NOUVEAU', idAssigne: null }), ticket(4, -90, { statut: 'RESOLU' }), ticket(5, 2),
  ]);
  await afficher();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('2 tickets hors délai à traiter');
  expect(screen.getByRole('link', { name: '2 tickets hors délai' })).toHaveAttribute('href', '/Tickets?suivi=EN_RETARD');
  expect(screen.getByRole('link', { name: "1 ticket à finir aujourd'hui" })).toHaveAttribute('href', '/Tickets?suivi=AUJOURDHUI');
  expect(screen.getByRole('link', { name: '1 ticket sans technicien' })).toHaveAttribute('href', '/Tickets?suivi=NON_ASSIGNES');
  expect(screen.getByRole('link', { name: '4 tickets ouverts' })).toHaveAttribute('href', '/Tickets?suivi=OUVERTS');
  expect(titres()).toEqual(['Ticket 2', 'Ticket 3', 'Ticket 5', 'Ticket 1']);
  expect(screen.getByText('Panne 3')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Produits à commander' }).closest('li')).toHaveTextContent('1 épuisé : Souris1');
  expect(screen.getByRole('link', { name: 'PC à remplacer' }).closest('li')).toHaveTextContent('PC-71');
  expect(screen.queryByRole('link', { name: /Échéances/ })).not.toBeInTheDocument();
});

test('filtres « Mes tickets » et « Sans technicien »', async () => {
  getTickets.mockResolvedValue([ticket(1, 30, { idAssigne: 10 }), ticket(2, -50), ticket(3, -3, { idAssigne: null })]);
  await afficher();
  fireEvent.click(screen.getByRole('button', { name: 'Mes tickets 1' }));
  expect(titres()).toEqual(['Ticket 1']);
  expect(screen.getByText('Moi')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ouvrir dans la liste' })).toHaveAttribute('href', '/Tickets?suivi=MES_TICKETS');
  fireEvent.click(screen.getByRole('button', { name: 'Sans technicien 1' }));
  expect(titres()).toEqual(['Ticket 3']);
});

test('« Je prends » : technicien connecté proposé, liste rechargée après validation', async () => {
  fetchTechnicians.mockResolvedValue([{ id_n: 10, utilisateur: 'Moi Même', equipe: 'Informatique DSI' }, { id_n: 11, utilisateur: 'Autre', equipe: 'Informatique DSI' }]);
  assignTicket.mockResolvedValue({});
  await afficher();
  fireEvent.click(screen.getByRole('button', { name: 'Je prends : Ticket 3' }));
  await waitFor(() => expect(screen.getByLabelText(/Technicien/)).toHaveValue('10'));
  fireEvent.click(screen.getByRole('button', { name: /Valider/ }));
  await waitFor(() => expect(getTickets).toHaveBeenCalledTimes(2));
  expect(assignTicket).toHaveBeenCalledWith(3, { idAssigne: 10, nomAssigne: 'N° 10 : Moi Même (Informatique DSI)', priorite: 'HAUTE' });
  expect(screen.queryByRole('button', { name: /Valider/ })).not.toBeInTheDocument();
});

test('« Résoudre » demande la solution puis recharge la liste', async () => {
  closeTicket.mockResolvedValue({});
  await afficher();
  fireEvent.click(screen.getByRole('button', { name: 'Résoudre : Ticket 2' }));
  fireEvent.change(screen.getByLabelText(/Solution apportée/), { target: { value: 'Câble remplacé' } });
  fireEvent.click(screen.getByText('Fermer', { selector: 'button[type=submit]' }));
  await waitFor(() => expect(closeTicket).toHaveBeenCalledWith(2, 'Câble remplacé', '', undefined, false));
  await waitFor(() => expect(getTickets).toHaveBeenCalledTimes(2));
});

test('rien d\'urgent : bandeau, échéances lointaines et travaux de fond, tickets en cours gardés', async () => {
  getTickets.mockResolvedValue([ticket(1, 30)]);
  fetchProduits.mockResolvedValue([]);
  fetchDocuments.mockResolvedValue([{ id: 1, nom_fichier: 'Licence', date_echeance: '2027-03-16' }]);
  render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
  expect(await screen.findByText("Rien d'urgent")).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Bonjour');
  expect(screen.queryByRole('link', { name: /hors délai/ })).not.toBeInTheDocument();
  expect(screen.getByText('Tickets en cours')).toBeInTheDocument();
  expect(titres()).toEqual(['Ticket 1']);
  expect(screen.getByText('dans 90 j')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'PC à passer sous Windows 11' })).toHaveAttribute('href', '/Home?onglet=parc');
});

test.each([
  ['un contrat échu', () => fetchDocuments.mockResolvedValue([{ id: 1, nom_fichier: 'Contrat.pdf', date_echeance: '2026-12-10' }])],
  ['une source en panne', () => fetchDocuments.mockRejectedValue(new Error('panne'))],
])('pas de « Rien d\'urgent » avec %s', async (_cas, preparer) => {
  getTickets.mockResolvedValue([]);
  fetchProduits.mockResolvedValue([]);
  preparer();
  await afficher();
  expect(screen.queryByText("Rien d'urgent")).not.toBeInTheDocument();
});

afterEach(() => { vi.useRealTimers(); });

test('une source en panne n\'efface pas les autres', async () => {
  fetchProduits.mockRejectedValue(new Error('panne'));
  await afficher();
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Produits à commander' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '2 tickets hors délai' })).toBeInTheDocument();
});

test('liste de produits illisible (pas un tableau) : l\'accueil s\'affiche quand même', async () => {
  fetchProduits.mockResolvedValue('<!doctype html><html></html>');
  await afficher();
  expect(screen.getByRole('link', { name: '2 tickets hors délai' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Produits à commander' })).not.toBeInTheDocument();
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
