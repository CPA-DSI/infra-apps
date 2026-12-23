import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CountEquipe, { totauxParLocal } from './CountEquipe';
import { fetchCountEquipe } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ fetchCountEquipe: vi.fn() }));

// L'API renvoie nombre_equipe en texte (COUNT(*) en BigInt)
const ligne = (equipe, nom_local, n) => ({ equipe, nom_local, nombre_equipe: String(n) });

beforeEach(() => vi.clearAllMocks());

describe('totauxParLocal', () => {
  test('additionne les équipes de chaque local, du plus au moins équipé', () => {
    expect(totauxParLocal([
      ligne('Audit', 'BNI', 3),
      ligne('Paie', 'MADAFIT', 4),
      ligne('Compta', 'BNI', 2),
      ligne('RH', null, 9),
      ligne('Vide', 'Réserve', 0),
      ligne('Juridique', 'Antsirabe', 4),
    ])).toEqual([
      { local: 'BNI', total: 5 },
      { local: 'Antsirabe', total: 4 },
      { local: 'MADAFIT', total: 4 },
      { local: 'Non renseigné', total: 9 },
    ]);
  });

  test('liste vide ou absente', () => {
    expect(totauxParLocal(null)).toEqual([]);
  });
});

describe('CountEquipe', () => {
  const totaux = () => within(screen.getByRole('list', { name: 'Ordinateurs par local' }))
    .getAllByRole('listitem').map(li => li.textContent);

  test('affiche le total par local, qui suit la recherche', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('Audit', 'BNI', 3), ligne('Paie', 'MADAFIT', 4), ligne('Compta', 'BNI', 2),
    ]);
    render(<CountEquipe />);

    expect(await screen.findByRole('list', { name: 'Ordinateurs par local' })).toBeInTheDocument();
    expect(totaux()).toEqual(['BNI5 PC', 'MADAFIT4 PC']);

    fireEvent.change(screen.getByRole('textbox', { name: "Rechercher dans l'inventaire" }), { target: { value: 'audit' } });
    expect(totaux()).toEqual(['BNI3 PC']);
  });

  test('aucune donnée : pas de ligne par local', async () => {
    fetchCountEquipe.mockResolvedValue([]);
    render(<CountEquipe />);
    expect(await screen.findByText('Aucune donnée à afficher')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Ordinateurs par local' })).not.toBeInTheDocument();
  });
});
