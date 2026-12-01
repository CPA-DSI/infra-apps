import React from 'react';
import { render, screen, act } from '@testing-library/react';
import QuickPreviewModal from './QuickPreviewModal';
import { apiClient } from '../../services/api/client';

vi.mock('../../services/api/client', () => ({ apiClient: { get: vi.fn() } }));

const FICHIERS = [
  { url: '/documents/1/fichier', filename: 'lent.csv', type: 'text/csv' },
  { url: '/documents/2/fichier', filename: 'rapide.csv', type: 'text/csv' },
];

// Réponses contrôlées par le test : chaque appel reste en attente jusqu'à ce
// que le test le résolve, comme un téléchargement plus ou moins long.
const appelsEnAttente = () => {
  const appels = {};
  apiClient.get.mockImplementation((url, { signal }) => new Promise((resolve) => {
    appels[url] = { resolve, signal };
  }));
  return appels;
};

describe('QuickPreviewModal : changement de fichier pendant un chargement', () => {
  afterEach(() => vi.clearAllMocks());

  test("la réponse tardive du fichier précédent n'écrase pas le fichier affiché", async () => {
    const appels = appelsEnAttente();
    const { rerender } = render(<QuickPreviewModal show files={FICHIERS} selectedIndex={0} onSelectIndex={() => {}} onHide={() => {}} />);

    // On passe au second fichier avant la fin du premier téléchargement
    rerender(<QuickPreviewModal show files={FICHIERS} selectedIndex={1} onSelectIndex={() => {}} onHide={() => {}} />);
    expect(appels['/documents/1/fichier'].signal.aborted).toBe(true);

    await act(async () => {
      appels['/documents/2/fichier'].resolve({ data: 'colonne_rapide;b\n1;2' });
    });
    expect(screen.getByText('colonne_rapide')).toBeInTheDocument();

    // Le premier fichier répond enfin : son contenu ne doit pas s'afficher
    await act(async () => {
      appels['/documents/1/fichier'].resolve({ data: 'colonne_lente;b\n3;4' });
    });
    expect(screen.queryByText('colonne_lente')).not.toBeInTheDocument();
    expect(screen.getByText('colonne_rapide')).toBeInTheDocument();
  });

  test("fermer l'aperçu annule le téléchargement en cours", () => {
    const appels = appelsEnAttente();
    const { unmount } = render(<QuickPreviewModal show files={FICHIERS} selectedIndex={0} onSelectIndex={() => {}} onHide={() => {}} />);

    unmount();
    expect(appels['/documents/1/fichier'].signal.aborted).toBe(true);
  });
});
