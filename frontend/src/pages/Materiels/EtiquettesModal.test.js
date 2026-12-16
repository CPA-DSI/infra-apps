import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import EtiquettesModal from './EtiquettesModal';

const PC = [
  { id_materiels: 4, code_pc: 'PCP-HP-0004' },
  { id_materiels: 5, code_pc: null, utilisateur: 'Bob', caracteristiques: 'HP / i5' },
  { id_materiels: 6, code_pc: null, est_vide: true, utilisateur: 'Sans PC' },
  { id_materiels: 7, code_pc: 'PC-7', utilisateur: 'Carole' },
];
const codeQr = (chemin) => screen.getByRole('img', { name: `Code QR : ${window.location.origin}${chemin}` });

test('une étiquette par PC, avec son code ; les PC à corriger sont signalés', () => {
  // Le double de PC-7 est dans le parc, pas dans les PC affichés
  render(<EtiquettesModal materiels={PC} parc={[...PC, { id_materiels: 8, code_pc: 'pc-7 ' }]} onClose={() => {}} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(codeQr('/m/PCP-HP-0004')).toBeInTheDocument();
  expect(screen.getByText('PCP-HP-0004')).toBeInTheDocument();
  const [sansCode, doublon] = screen.getAllByRole('status');
  expect(sansCode).toHaveTextContent('1 PC sans code');
  expect(sansCode).toHaveTextContent('Bob (HP / i5)');
  expect(doublon).toHaveTextContent('PC-7');
  // Tests sur localhost : l'avertissement doit s'afficher
  expect(screen.getByRole('alert')).toHaveTextContent('valable sur cet ordinateur seulement');
});

test('étiquettes des écrans, sans les réformés ; code encodé dans l\'adresse', () => {
  const ecrans = [
    { id_ecran: 7, code_ecran: 'ECR 007', statut: 'EN_STOCK' },
    { id_ecran: 8, code_ecran: 'ECR-008', statut: 'REFORME' },
  ];
  render(<EtiquettesModal ecrans={ecrans} onClose={() => {}} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(codeQr('/e/ECR%20007')).toBeInTheDocument();
  expect(screen.getByText('ECR 007')).toBeInTheDocument();
});

test('traits de découpe à la demande', () => {
  render(<EtiquettesModal materiels={PC} onClose={() => {}} />);
  expect(screen.getByRole('list')).not.toHaveClass('etq-planche--decoupe');
  fireEvent.click(screen.getByLabelText(/traits de découpe/));
  expect(screen.getByRole('list')).toHaveClass('etq-planche--decoupe');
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
