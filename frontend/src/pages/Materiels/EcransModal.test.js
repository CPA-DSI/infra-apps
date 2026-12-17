import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import EcransModal from './EcransModal';
import { addEcran, fetchEcrans, updateEcran } from '../../services/api';

vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchEcrans: vi.fn(),
  addEcran: vi.fn(),
  updateEcran: vi.fn(),
}));

const ECRANS = [
  { id_ecran: 1, code_ecran: 'ECR-1', modele: 'HP', date_ecran: '2026-01-15T00:00:00.000Z', statut: 'EN_STOCK', commentaire: 'note' },
  { id_ecran: 2, code_ecran: 'ECR-2', modele: null, date_ecran: null, statut: 'EN_STOCK', commentaire: null },
];
const onEcranModifie = vi.fn();

const ouvrirModification = async () => {
  render(<EcransModal onClose={() => {}} onEcranModifie={onEcranModifie} />);
  fireEvent.click(await screen.findByRole('button', { name: "Modifier l'écran ECR-1" }));
};
const saisirCode = (value) => fireEvent.change(screen.getByLabelText(/^Code écran/), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  fetchEcrans.mockResolvedValue(ECRANS);
});

test('Modifier préremplit le formulaire, prévient pour l\'étiquette et enregistre', async () => {
  updateEcran.mockResolvedValue({ ...ECRANS[0], code_ecran: 'ECR-9' });
  await ouvrirModification();
  expect(screen.getByLabelText(/^Code écran/)).toHaveValue('ECR-1');
  expect(screen.getByLabelText('Date écran')).toHaveValue('2026-01-15');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  saisirCode('ECR-9');
  expect(screen.getByRole('status')).toHaveTextContent('réimprimez-la');
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

  expect(await screen.findByText('Écran ECR-9 modifié.')).toBeInTheDocument();
  expect(updateEcran).toHaveBeenCalledExactlyOnceWith(1, { code_ecran: 'ECR-9', modele: 'HP', date_ecran: '2026-01-15', commentaire: 'note' });
  expect(onEcranModifie).toHaveBeenCalledOnce();
  expect(fetchEcrans).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Ajouter en stock' })).toBeInTheDocument();
});

test('un refus du serveur garde la saisie ; Annuler revient à l\'ajout', async () => {
  updateEcran.mockRejectedValue(new Error('Le code écran ECR-2 est déjà utilisé.'));
  await ouvrirModification();
  saisirCode('ECR-2');
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByText('Le code écran ECR-2 est déjà utilisé.')).toBeInTheDocument();
  expect(screen.getByLabelText(/^Code écran/)).toHaveValue('ECR-2');

  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(screen.getByLabelText(/^Code écran/)).toHaveValue('');
  expect(onEcranModifie).not.toHaveBeenCalled();
});

test('l\'ajout en stock garde le modèle pour l\'écran suivant', async () => {
  addEcran.mockResolvedValue({ id_ecran: 3, code_ecran: 'ECR-3' });
  render(<EcransModal onClose={() => {}} />);
  await screen.findByText('ECR-1');
  saisirCode('ECR-3');
  fireEvent.change(screen.getByLabelText('Marque / modèle'), { target: { value: 'DELL' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter en stock' }));
  expect(await screen.findByText('Écran ECR-3 ajouté en stock.')).toBeInTheDocument();
  expect(screen.getByLabelText(/^Code écran/)).toHaveValue('');
  expect(screen.getByLabelText('Marque / modèle')).toHaveValue('DELL');
});
