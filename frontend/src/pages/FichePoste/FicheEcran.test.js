import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import FicheEcran from './FicheEcran';
import { fetchFicheEcran } from '../../services/api';

let role = 'IT_ADMIN';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role, id_n: 10 } }) }));
vi.mock('../../services/api', () => ({
  fetchFicheEcran: vi.fn(),
  STATUTS_ECRAN_LABELS: { EN_STOCK: 'En stock', AFFECTE: 'Affecté' },
}));

const FICHE = {
  id_ecran: 3, code_ecran: 'ECR HP&3', modele: 'HP E24', statut: 'AFFECTE',
  materiel: { id_materiels: 4, code_pc: 'PC-004', utilisateur: 'Alice', local: { nom_local: 'Siège' }, salle: '12' },
  affectations: [
    { id_affectation: 2, nom_utilisateur: 'Alice', date_debut: '2026-02-05T08:00:00Z', date_fin: null, nom_affecte_par: '1 - DSI', etat_remise: 'Bon', materiel: { id_materiels: 4, code_pc: 'PC-004', date_suppression: null } },
    { id_affectation: 1, nom_utilisateur: 'Bob', date_debut: '2026-01-05T08:00:00Z', date_fin: '2026-02-05T08:00:00Z', materiel: { id_materiels: 1, code_pc: 'PC-001', date_suppression: '2026-03-01T08:00:00Z' } },
  ],
};

const afficher = () => render(
  <MemoryRouter initialEntries={['/e/3']}>
    <Routes><Route path="/e/:id" element={<FicheEcran />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { role = 'IT_ADMIN'; });

test('DSI : signalement sur le poste actuel, historique des affectations', async () => {
  fetchFicheEcran.mockResolvedValue(FICHE);
  afficher();
  expect(await screen.findByRole('heading', { name: 'ECR HP&3' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Signaler un problème' }))
    .toHaveAttribute('href', '/Tickets?nouveau=1&materiel=4&ecran=ECR%20HP%263');
  // PC actuel : dans la fiche et dans l'affectation en cours
  for (const lien of screen.getAllByRole('link', { name: 'PC-004' })) expect(lien).toHaveAttribute('href', '/m/PC-004');
  expect(screen.getByText('En cours')).toBeInTheDocument();
  expect(screen.getByText(/par 1 - DSI/)).toBeInTheDocument();
  expect(screen.getByText('État à la remise : Bon')).toBeInTheDocument();
  // PC supprimé du parc : son code, sans lien
  expect(screen.getByText('Bob – PC-001')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'PC-001' })).not.toBeInTheDocument();
});

test('écran en stock : pas de signalement possible', async () => {
  fetchFicheEcran.mockResolvedValue({ ...FICHE, statut: 'EN_STOCK', materiel: null, affectations: [] });
  afficher();
  expect(await screen.findByText('En stock')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Signaler un problème' })).not.toBeInTheDocument();
});

test('utilisateur : sans les emplacements ; écran d\'un autre : message clair', async () => {
  role = 'USER';
  fetchFicheEcran.mockResolvedValue({ ...FICHE, affectations: [] });
  const { unmount } = afficher();
  expect(await screen.findByText('Alice')).toBeInTheDocument();
  expect(screen.queryByText('Historique des affectations')).not.toBeInTheDocument();
  unmount();
  fetchFicheEcran.mockRejectedValue(new Error("Cet écran n'est pas le vôtre : sa fiche est réservée à la DSI."));
  afficher();
  expect(await screen.findByRole('alert')).toHaveTextContent("Cet écran n'est pas le vôtre");
});
