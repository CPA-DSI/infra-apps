import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import FichePoste from './FichePoste';
import { fetchFichePoste } from '../../services/api';

let role = 'IT_ADMIN';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role, id_n: 10 } }) }));
vi.mock('../../services/api', () => ({ fetchFichePoste: vi.fn() }));

const FICHE = {
  id_materiels: 4, code_pc: 'PC-004', utilisateur: 'Alice', equipe: 'Compta', caracteristiques: 'HP / i5', nom_local: 'Siège', salle: '12',
  tickets: [{ idTicket: 9, titre: 'Dépannage – Messagerie', statut: 'RESOLU', numeroTicket: 'TICK-1', dateCreation: '2026-12-01T08:00:00Z' }],
  interventions: [{ id_intervention: 1, type: 'DEPANNAGE', sous_type: 'MESSAGERIE', description: 'Panne', solution: 'Profil recréé', date_intervention: '2026-12-02T08:00:00Z' }],
};

const afficher = () => render(
  <MemoryRouter initialEntries={['/m/4']}>
    <Routes><Route path="/m/:id" element={<FichePoste />} /></Routes>
  </MemoryRouter>,
);

test('DSI : signalement, poste, tickets et interventions', async () => {
  role = 'IT_ADMIN';
  fetchFichePoste.mockResolvedValue(FICHE);
  afficher();
  expect(await screen.findByRole('heading', { name: 'PC-004' })).toBeInTheDocument();
  expect(fetchFichePoste).toHaveBeenCalledWith('4');
  expect(screen.getByRole('link', { name: 'Signaler un problème' })).toHaveAttribute('href', '/Tickets?nouveau=1&materiel=4');
  expect(screen.getByText('Siège, salle 12')).toBeInTheDocument();
  expect(screen.getByText('Profil recréé')).toBeInTheDocument();
});

test('utilisateur : pas de section interventions', async () => {
  role = 'USER';
  fetchFichePoste.mockResolvedValue({ ...FICHE, interventions: [] });
  afficher();
  expect(await screen.findByText('Mes demandes sur ce poste')).toBeInTheDocument();
  expect(screen.queryByText('Dernières interventions')).not.toBeInTheDocument();
});

test('poste d\'un autre : message clair, sans bouton de signalement', async () => {
  fetchFichePoste.mockRejectedValue(new Error("Ce poste n'est pas le vôtre : sa fiche est réservée à la DSI."));
  afficher();
  expect(await screen.findByRole('alert')).toHaveTextContent("Ce poste n'est pas le vôtre");
  expect(screen.queryByRole('link', { name: 'Signaler un problème' })).not.toBeInTheDocument();
});
