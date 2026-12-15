import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AssignTicketModal from './AssignTicketModal';
import { assignTicket } from '../../services/api';
import { notify } from '../../utils/swal';

vi.mock('../../utils/swal', () => ({ notify: vi.fn() }));
vi.mock('../../services/api', () => ({
  fetchTechnicians: vi.fn(() => Promise.resolve([
    { id_n: 1, utilisateur: 'Tina', equipe: 'Informatique DSI' },
    { id_n: 2, utilisateur: 'Marc', equipe: 'Informatique DSI' },
  ])),
  assignTicket: vi.fn(() => Promise.resolve({})),
}));

const TICKET = { idTicket: 3, numeroTicket: 'TICK-2026-000003', titre: 'Autre', statut: 'NOUVEAU', priorite: 'MOYENNE', idAssigne: null };

const ouvrir = async (ticket) => {
  const onClose = vi.fn();
  const onSuccess = vi.fn();
  render(<AssignTicketModal ticket={ticket} onClose={onClose} onSuccess={onSuccess} />);
  await screen.findByRole('option', { name: /Tina/ });
  return { onClose, onSuccess };
};

beforeEach(() => vi.clearAllMocks());

describe('AssignTicketModal', () => {
  test('envoie le technicien et la priorité choisis', async () => {
    const { onClose, onSuccess } = await ouvrir(TICKET);
    expect(screen.getByText(/passera au statut/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Valider/ }).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Technicien/), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Priorité/), { target: { value: 'URGENTE' } });
    fireEvent.click(screen.getByRole('button', { name: /Valider/ }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(assignTicket).toHaveBeenCalledWith(3, { idAssigne: 2, nomAssigne: 'N° 2 : Marc (Informatique DSI)', priorite: 'URGENTE' });
    expect(onClose).toHaveBeenCalled();
  });

  test('réassignation : part du technicien et de la priorité actuels', async () => {
    await ouvrir({ ...TICKET, statut: 'EN_COURS', idAssigne: 1, priorite: 'HAUTE' });
    expect(screen.getByText('Réassigner le ticket')).toBeTruthy();
    expect(screen.getByLabelText(/Technicien/).value).toBe('1');
    expect(screen.getByLabelText(/Priorité/).value).toBe('HAUTE');
    expect(screen.queryByText(/passera au statut/)).toBeNull();
  });

  test('en cas d\'échec, affiche l\'erreur et reste ouverte', async () => {
    assignTicket.mockRejectedValueOnce(new Error('Ce ticket est fermé'));
    const { onClose } = await ouvrir({ ...TICKET, idAssigne: 1 });
    fireEvent.click(screen.getByRole('button', { name: /Valider/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Erreur: Ce ticket est fermé', 'error'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
