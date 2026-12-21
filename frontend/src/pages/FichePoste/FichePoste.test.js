import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import FichePoste from './FichePoste';
import { fetchFichePoste } from '../../services/api';

let role = 'IT_ADMIN';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role, id_n: 10 } }) }));
vi.mock('../../services/api', () => ({
  fetchFichePoste: vi.fn(),
  fetchMaterielPassword: vi.fn(),
  getDocumentFileUrl: (id, { inline } = {}) => `/api/documents/${id}/fichier${inline ? '?inline=1' : ''}`,
}));

const FICHE = {
  id_materiels: 4, code_pc: 'PC-004', utilisateur: 'Alice', equipe: 'Compta', caracteristiques: 'HP / i5', nom_local: 'Siège', salle: '12',
  tickets: [{ idTicket: 9, titre: 'Dépannage – Messagerie', statut: 'RESOLU', numeroTicket: 'TICK-1', dateCreation: '2026-12-01T08:00:00Z' }],
  interventions: [{ id_intervention: 1, type: 'DEPANNAGE', sous_type: 'MESSAGERIE', description: 'Panne', solution: 'Profil recréé', date_intervention: '2026-12-02T08:00:00Z' }],
};

// Détail renvoyé à la DSI seulement
const DETAIL = {
  id_n: 10, commentaire: 'Batterie à surveiller', lan: true, hdmi: false, usb: null, clavier: true, a_mdp_pc: true, a_mdp_admin: false,
  affectations: [{ id_affectation: 5, type_affectation: 'ECRAN', nom_utilisateur: 'Alice', date_debut: '2026-03-01T08:00:00Z', date_fin: null, etat_remise: 'Neuf', nom_affecte_par: '1 - DSI', ecran: { id_ecran: 3, code_ecran: 'ECR-3' } }],
  documents: [
    { id: 7, nom_fichier: 'Office 365', categorie: 'LICENCE_LOGICIELLE', date_echeance: '2020-01-31T00:00:00.000Z' },
    { id: 8, nom_fichier: 'Plan du câblage', categorie: 'SCHEMA_RESEAU', date_echeance: null },
    { id: 9, nom_fichier: 'Facture HP', categorie: 'FACTURE', date_echeance: null },
  ],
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

test('DSI : réseau, accès, licences, documents et affectations', async () => {
  role = 'IT_ADMIN';
  fetchFichePoste.mockResolvedValue({ ...FICHE, ...DETAIL });
  afficher();
  expect(await screen.findByRole('heading', { name: 'Réseau et connectiques' })).toBeInTheDocument();
  expect(screen.getByText('Batterie à surveiller')).toBeInTheDocument();
  expect(screen.getByText('Non renseigné')).toBeInTheDocument(); // USB
  expect(screen.getByRole('link', { name: 'Plan du câblage' })).toHaveAttribute('href', '/api/documents/8/fichier?inline=1');
  // Mot de passe local enregistré (masqué), admin absent
  expect(screen.getByRole('button', { name: 'Afficher : Mot de passe local' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Afficher : Mot de passe admin' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Office 365' })).toBeInTheDocument();
  expect(screen.getByText('Échue')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Facture HP' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'ECR-3' })).toHaveAttribute('href', '/e/ECR-3');
  expect(screen.getByText('État à la remise : Neuf')).toBeInTheDocument();
});

test('utilisateur : pas de section interventions', async () => {
  role = 'USER';
  fetchFichePoste.mockResolvedValue({ ...FICHE, interventions: [] });
  afficher();
  expect(await screen.findByText('Mes demandes sur ce poste')).toBeInTheDocument();
  expect(screen.queryByText('Dernières interventions')).not.toBeInTheDocument();
  expect(screen.queryByText('Réseau et connectiques')).not.toBeInTheDocument();
  expect(screen.queryByText('Licences')).not.toBeInTheDocument();
});

test('poste d\'un autre : message clair, sans bouton de signalement', async () => {
  fetchFichePoste.mockRejectedValue(new Error("Ce poste n'est pas le vôtre : sa fiche est réservée à la DSI."));
  afficher();
  expect(await screen.findByRole('alert')).toHaveTextContent("Ce poste n'est pas le vôtre");
  expect(screen.queryByRole('link', { name: 'Signaler un problème' })).not.toBeInTheDocument();
});
