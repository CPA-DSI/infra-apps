// Liste déroulante « État Batterie » des formulaires d'ajout et de modification.
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AddModal from './AddModal';
import EditModal from './EditModal';

vi.mock('../../services/api', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchALocaux: vi.fn().mockResolvedValue([]),
  fetchAMarques: vi.fn().mockResolvedValue([]),
  fetchAllMateriels: vi.fn().mockResolvedValue([]),
}));

const champ = () => within(screen.getByText('État Batterie').closest('.add-modal-form-group'));
const choix = () => {
  fireEvent.keyDown(champ().getByRole('combobox'), { key: 'ArrowDown' });
  return champ().getAllByRole('option').map((option) => option.textContent);
};
const CHOIX = ['0H', 'Moins de 30 mn', 'Plus de 1H', 'Plus de 2H', 'Plus de 3H'];
const modifier = async (etat_batterie) => {
  const data = { id_materiels: 1, id_n: 10, utilisateur: 'Alice', etat_pc: 'Bon', etat_batterie };
  render(<EditModal isOpen onClose={() => {}} data={data} onUpdateSuccess={() => {}} />);
  await waitFor(() => expect(champ().getByRole('combobox')).toBeInTheDocument());
};

test('ajout : rien par défaut, cinq choix', async () => {
  render(<AddModal onClose={() => {}} onMaterialAdded={() => {}} />);
  await waitFor(() => expect(champ().getByText('Sélectionner...')).toBeInTheDocument());
  expect(choix()).toEqual(CHOIX);
  fireEvent.click(champ().getByRole('option', { name: 'Plus de 2H' }));
  expect(champ().getByText('Plus de 2H')).toBeInTheDocument();
});

test('modification : valeur de la liste sélectionnée, sans doublon', async () => {
  await modifier('Plus de 1H');
  expect(champ().getByText('Plus de 1H')).toBeInTheDocument();
  expect(choix()).toEqual(CHOIX);
});

test('modification : une ancienne valeur libre reste affichée et proposée', async () => {
  await modifier('5H');
  expect(champ().getByText('5H')).toBeInTheDocument();
  expect(choix()).toEqual([...CHOIX, '5H']);
});
