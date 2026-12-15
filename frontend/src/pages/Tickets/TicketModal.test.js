import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TicketModal from './TicketModal';
import { createTicket, updateTicket } from '../../services/api';
import { notify } from '../../utils/swal';

let role = 'IT_ADMIN';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role, id_n: 10 } }) }));
vi.mock('../../utils/swal', () => ({ notify: vi.fn() }));
vi.mock('../../services/api', () => ({
  fetchAllMateriels: vi.fn(() => Promise.resolve([{ id_materiels: 7, id_n: 10, utilisateur: 'Alice', caracteristiques: 'PC' }])),
  fetchTechnicians: vi.fn(() => Promise.resolve([])),
  fetchAllUsers: vi.fn(() => Promise.resolve([{ id_n: 10, id_user: 1, materiel: { id_n: 10, utilisateur: 'Alice' } }])),
  createTicket: vi.fn((data) => Promise.resolve(data)),
  updateTicket: vi.fn((id, data) => Promise.resolve({ idTicket: id, ...data })),
}));

const TICKET = {
  idTicket: 3, numeroTicket: 'TICK-2026-000003', description: 'Bourrage papier', statut: 'NOUVEAU', priorite: 'MOYENNE',
  idMateriels: 7, idDemandeur: 10, idAssigne: null,
};

const ouvrir = async (ticketData) => {
  render(<TicketModal show type="edit" ticketData={ticketData} onClose={() => {}} />);
  return screen.findByRole('button', { name: /^Type/ });
};

const choisirType = (champ, libelle) => {
  fireEvent.click(champ);
  fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${libelle}`) }));
};

const sauvegarder = () => fireEvent.submit(screen.getByRole('button', { name: /Sauvegarder/ }).closest('form'));

beforeEach(() => {
  role = 'IT_ADMIN';
  vi.clearAllMocks();
});

describe('TicketModal : type du ticket', () => {
  test('envoie le type et le sous-type choisis, jamais de titre', async () => {
    const champ = await ouvrir({ ...TICKET, titre: 'Dépannage – Messagerie', type: 'DEPANNAGE', sous_type: 'MESSAGERIE' });
    choisirType(champ, 'Imprimante / Scanner');
    expect(screen.getByText(/Bourrage, pilote/)).toBeTruthy();

    sauvegarder();
    await waitFor(() => expect(updateTicket).toHaveBeenCalled());
    const envoye = updateTicket.mock.calls[0][1];
    expect(envoye).toMatchObject({ type: 'DEPANNAGE', sous_type: 'IMPRIMANTE_SCANNER' });
    expect(envoye).not.toHaveProperty('titre');
  });

  test('propose tout Dépannage, Installation logiciel et Autre, rien d\'autre', async () => {
    fireEvent.click(await ouvrir({ ...TICKET, titre: 'Autre', type: 'AUTRE' }));
    // 8 sous-types de Dépannage + Installation logiciel + Autre (les <option>
    // natives des listes Statut et Priorité ne sont pas comptées)
    const optionsType = screen.getAllByRole('option').filter(o => o.tagName !== 'OPTION');
    expect(optionsType).toHaveLength(10);
    expect(screen.getByRole('option', { name: /^Imprimante \/ Scanner/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Serveur \/ Partage/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Installation logiciel/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Autre/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /^Nouveau poste/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /^Question \/ Conseil/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /^Préventif/ })).toBeNull();
  });

  test('un ancien ticket sans type rappelle son titre et exige un type', async () => {
    await ouvrir({ ...TICKET, titre: 'Imprimante HP bloquée', type: null, sous_type: null });
    expect(screen.getByText('Titre actuel : Imprimante HP bloquée')).toBeTruthy();

    sauvegarder();
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Erreur: Le type est obligatoire.', 'error'));
    expect(updateTicket).not.toHaveBeenCalled();
  });

  test('un USER modifie seulement le type et la description', async () => {
    role = 'USER';
    const champ = await ouvrir({ ...TICKET, titre: 'Autre', type: 'AUTRE' });
    choisirType(champ, 'Installation logiciel');

    sauvegarder();
    await waitFor(() => expect(updateTicket).toHaveBeenCalled());
    expect(updateTicket.mock.calls[0][1]).toEqual({
      type: 'INSTALLATION', sous_type: 'LOGICIEL', description: 'Bourrage papier',
    });
  });

  test('un USER crée un ticket sans voir ni envoyer assignation, statut et priorité', async () => {
    role = 'USER';
    render(<TicketModal show type="add" onClose={() => {}} />);
    const champ = await screen.findByRole('button', { name: /^Type/ });
    expect(screen.queryByText(/Assigné à/)).toBeNull();
    expect(screen.queryByText('Priorité')).toBeNull();
    expect(screen.queryByText('Statut')).toBeNull();

    choisirType(champ, 'Autre');
    fireEvent.change(screen.getByPlaceholderText('Entrez description'), { target: { value: 'Écran noir' } });
    sauvegarder();
    await waitFor(() => expect(createTicket).toHaveBeenCalled());
    const envoye = createTicket.mock.calls[0][0];
    expect(envoye).toMatchObject({ type: 'AUTRE', description: 'Écran noir', idMateriels: 7, idDemandeur: 10 });
    ['idAssigne', 'nomAssigne', 'statut', 'priorite'].forEach(c => expect(envoye).not.toHaveProperty(c));
  });

  test('la DSI garde assignation, statut et priorité', async () => {
    await ouvrir({ ...TICKET, titre: 'Autre', type: 'AUTRE' });
    expect(screen.getByText(/Assigné à/)).toBeTruthy();
    expect(screen.getByText('Statut')).toBeTruthy();
    expect(screen.getByText('Priorité')).toBeTruthy();
  });
});
