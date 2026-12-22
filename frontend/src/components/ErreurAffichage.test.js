import { render, screen } from '@testing-library/react';
import ErreurAffichage from './ErreurAffichage';

const Plante = () => {
  throw new TypeError("Cannot read properties of undefined (reading 'length')");
};

test('une page qui plante affiche un message au lieu d\'une page blanche', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<ErreurAffichage><Plante /></ErreurAffichage>);
  expect(screen.getByRole('alert')).toHaveTextContent("Cette page n'a pas pu s'afficher");
  expect(screen.getByText(/reading 'length'/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Recharger la page' })).toBeInTheDocument();
  console.error.mockRestore();
});

test('sans erreur, la page s\'affiche normalement', () => {
  render(<ErreurAffichage><p>Contenu</p></ErreurAffichage>);
  expect(screen.getByText('Contenu')).toBeInTheDocument();
});
