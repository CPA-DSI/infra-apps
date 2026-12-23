import React from 'react';
import { render, screen } from '@testing-library/react';
import { PastilleSociete } from './SelecteurSociete';
import { SocieteProvider } from '../../contexts/SocieteContext';
import { useAuth } from '../../contexts/AuthContext';
import { CLE_STOCKAGE } from '../../services/societe';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));

const renderPastille = (role, choix) => {
  if (choix) window.localStorage.setItem(CLE_STOCKAGE, choix);
  useAuth.mockReturnValue({ user: { role } });
  return render(
    <SocieteProvider>
      <PastilleSociete />
    </SocieteProvider>
  );
};

afterEach(() => window.localStorage.removeItem(CLE_STOCKAGE));

describe('PastilleSociete', () => {
  test('affiche la société choisie à la connexion (IT_ADMIN)', () => {
    renderPastille('IT_ADMIN', 'CPA');
    expect(screen.getByLabelText('Société affichée : EXPERTS CPA')).toHaveTextContent('EXPERTS CPA');
  });

  test('affiche « Toutes sociétés » sans choix (DIRECTION)', () => {
    renderPastille('DIRECTION');
    expect(screen.getByText('Toutes sociétés')).toBeInTheDocument();
  });

  test('rien pour un utilisateur simple', () => {
    const { container } = renderPastille('USER', 'RFC');
    expect(container).toBeEmptyDOMElement();
  });
});
