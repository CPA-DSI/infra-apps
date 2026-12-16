import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import EtiquettesModal, { lienFiche, lienFicheEcran } from './EtiquettesModal';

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

test('étiquettes des écrans, sans les réformés', () => {
  const ecrans = [
    { id_ecran: 7, code_ecran: 'ECR-007', statut: 'EN_STOCK' },
    { id_ecran: 8, code_ecran: 'ECR-008', statut: 'REFORME' },
  ];
  render(<EtiquettesModal ecrans={ecrans} onClose={() => {}} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('img', { name: `Code QR : ${lienFicheEcran(7)}` })).toBeInTheDocument();
  expect(screen.getByText('ECR-007')).toBeInTheDocument();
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
