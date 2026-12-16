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
  affectations: [{ id_affectation: 1, nom_utilisateur: 'Bob', date_debut: '2026-01-05T08:00:00Z', date_fin: '2026-02-05T08:00:00Z', materiel: { code_pc: 'PC-001' } }],
};

const afficher = () => render(
  <MemoryRouter initialEntries={['/e/3']}>
    <Routes><Route path="/e/:id" element={<FicheEcran />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { role = 'IT_ADMIN'; });

test('DSI : signalement sur le poste actuel, emplacements successifs', async () => {
  fetchFicheEcran.mockResolvedValue(FICHE);
  afficher();
  expect(await screen.findByRole('heading', { name: 'ECR HP&3' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Signaler un problème' }))
    .toHaveAttribute('href', '/Tickets?nouveau=1&materiel=4&ecran=ECR%20HP%263');
  expect(screen.getByRole('link', { name: 'PC-004' })).toHaveAttribute('href', '/m/PC-004');
  expect(screen.getByText('Bob – PC-001')).toBeInTheDocument();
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
  expect(screen.queryByText('Derniers emplacements')).not.toBeInTheDocument();
  unmount();
  fetchFicheEcran.mockRejectedValue(new Error("Cet écran n'est pas le vôtre : sa fiche est réservée à la DSI."));
  afficher();
  expect(await screen.findByRole('alert')).toHaveTextContent("Cet écran n'est pas le vôtre");
});
