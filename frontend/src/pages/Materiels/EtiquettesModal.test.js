import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import EtiquettesModal, { lienFiche } from './EtiquettesModal';

const PC = [
  { id_materiels: 4, code_pc: 'PC-004' },
  { id_materiels: 5, code_pc: null },
  { id_materiels: 6, code_pc: null, est_vide: true },
];

test('une étiquette par PC, sans les fiches « Sans poste »', () => {
  render(<EtiquettesModal materiels={PC} onClose={() => {}} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('img', { name: `Code QR : ${lienFiche(4)}` })).toBeInTheDocument();
  expect(screen.getByText('PC-004')).toBeInTheDocument();
  expect(screen.getByText('Fiche 5')).toBeInTheDocument();
  // Tests sur localhost : l'avertissement doit s'afficher
  expect(screen.getByRole('alert')).toHaveTextContent('valable sur cet ordinateur seulement');
});

test('Imprimer ouvre l\'impression du navigateur ; inactif sans PC', () => {
  window.print = vi.fn();
  const { unmount } = render(<EtiquettesModal materiels={PC} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Imprimer' }));
  expect(window.print).toHaveBeenCalledOnce();
  unmount();
  render(<EtiquettesModal materiels={[]} onClose={() => {}} />);
  expect(screen.getByRole('button', { name: 'Imprimer' })).toBeDisabled();
});
