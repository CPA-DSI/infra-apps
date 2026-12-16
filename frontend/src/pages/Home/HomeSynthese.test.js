import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HomeSynthese from './HomeSynthese';
import { fetchDocuments, fetchEtatParc, fetchProduits, getTickets } from '../../services/api';

vi.mock('../../services/api', () => ({
  getTickets: vi.fn(), fetchEtatParc: vi.fn(), fetchProduits: vi.fn(), fetchDocuments: vi.fn(),
}));

const dans = (heures) => new Date(Date.now() + heures * 3600 * 1000).toISOString();
const ticket = (id, heures, extra = {}) => ({
  idTicket: id, titre: `Ticket ${id}`, statut: 'EN_COURS', priorite: 'HAUTE', dateLimite: dans(heures), idAssigne: 1, nomDemandeur: `Demandeur ${id}`, ...extra,
});

const afficher = async () => {
  render(<MemoryRouter><HomeSynthese /></MemoryRouter>);
  await screen.findByText('À traiter en premier');
};

beforeEach(() => {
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
