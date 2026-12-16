import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TicketList from './TicketList';
import { getTickets } from '../../services/api';

let role = 'IT_ADMIN';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role, id_n: 10 } }) }));
vi.mock('../../services/api', async (importOriginal) => {
  const original = await importOriginal();
  return Object.fromEntries(Object.keys(original).map((nom) => [nom, vi.fn().mockResolvedValue([])]));
});
vi.mock('./TicketModal', () => ({
  default: ({ show, type, ticketData }) => (show ? <p>{`modale ${type} ${ticketData?.idMateriels ?? ''} ${ticketData?.description ?? ''}`}</p> : null),
}));
vi.mock('./TicketDetailsModal', () => ({ default: ({ show, ticketId }) => (show ? <p>{`détail ${ticketId}`}</p> : null) }));

const H = 3600 * 1000;
const ticket = (id, heures, extra = {}) => ({
  idTicket: id, numeroTicket: `TICK-${id}`, titre: 'Autre', statut: 'EN_COURS', priorite: 'HAUTE',
  dateCreation: '2026-12-01T08:00:00Z', dateLimite: new Date(Date.now() + heures * H).toISOString(), idAssigne: 1, ...extra,
});

const afficher = async (adresse = '/Tickets') => {
  getTickets.mockResolvedValue([
    ticket(1, 30), ticket(2, -3), ticket(3, -50),
    ticket(4, -60, { statut: 'RESOLU', resoluDansDelai: true, fermeture: { dateFermeture: new Date().toISOString() } }),
  ]);
  render(<MemoryRouter initialEntries={[adresse]}><TicketList /></MemoryRouter>);
  await screen.findByText('TICK-2');
};
const numeros = () => screen.getAllByText(/^TICK-\d$/).map((e) => e.textContent);

beforeEach(() => { role = 'IT_ADMIN'; });

test('la DSI voit le délai, le filtre « En retard » et la part résolue à temps', async () => {
  await afficher();
  expect(screen.getByText('Retard 2 j')).toBeInTheDocument();
  expect(screen.getByText('100 %')).toBeInTheDocument();
  const filtre = screen.getByLabelText('Filtrer par suivi');
  expect(within(filtre).getByText('En retard (2)')).toBeInTheDocument();
  fireEvent.change(filtre, { target: { value: 'EN_RETARD' } });
  expect(numeros()).toEqual(['TICK-3', 'TICK-2']);
});

test('lien de l\'accueil : liste filtrée sur les retards', async () => {
  await afficher('/Tickets?suivi=EN_RETARD');
  expect(numeros()).toEqual(['TICK-3', 'TICK-2']);
});

test('liens de l\'accueil : mes tickets et tickets ouverts', async () => {
  getTickets.mockResolvedValue([]);
  await afficher('/Tickets?suivi=OUVERTS');
  expect(numeros()).toEqual(['TICK-3', 'TICK-2', 'TICK-1']);
  fireEvent.change(screen.getByLabelText('Filtrer par suivi'), { target: { value: 'MES_TICKETS' } });
  expect(screen.queryByText(/^TICK-\d$/)).not.toBeInTheDocument();
});

test('lien d\'un e-mail : détail ouvert, ticket en tête avec sa discussion', async () => {
  await afficher('/Tickets?ticket=2');
  expect(screen.getByText('détail 2')).toBeInTheDocument();
  expect(numeros()[0]).toBe('TICK-2');
  expect(await screen.findByPlaceholderText('Ajouter un commentaire...')).toBeInTheDocument();
});

test('fiche d\'un poste : nouveau ticket sur ce poste', async () => {
  await afficher('/Tickets?nouveau=1&materiel=7');
  expect(screen.getByText('modale add 7')).toBeInTheDocument();
});

test('fiche d\'un écran : le code de l\'écran est rappelé dans la description', async () => {
  await afficher('/Tickets?nouveau=1&materiel=7&ecran=ECR-12');
  expect(screen.getByText('modale add 7 Écran ECR-12 :')).toBeInTheDocument();
});

test('un utilisateur voit la date de création, pas le suivi interne', async () => {
  role = 'USER';
  await afficher('/Tickets?suivi=EN_RETARD');
  expect(screen.getByRole('columnheader', { name: /Créé le/ })).toBeInTheDocument();
  expect(screen.queryByText(/Retard/)).not.toBeInTheDocument();
  expect(numeros()).toHaveLength(4);
});
