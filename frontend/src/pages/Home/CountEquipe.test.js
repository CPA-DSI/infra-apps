import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CountEquipe, { totauxParLocal, poleDe, estStock } from './CountEquipe';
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

describe('poleDe / estStock', () => {
  test('le pôle est la partie avant « / »', () => {
    expect(poleDe('OPTIQUE / Sata')).toBe('OPTIQUE');
    expect(poleDe('EXAULIA /EXPONENS')).toBe('EXAULIA');
    expect(poleDe('JURIDIQUE')).toBe('JURIDIQUE');
    expect(poleDe(null)).toBe('Non renseigné');
  });

  test('Stock reconnu quelle que soit la casse', () => {
    expect(estStock(' Stock ')).toBe(true);
    expect(estStock('STOCK')).toBe(true);
    expect(estStock('Stockage')).toBe(false);
  });
});

describe('CountEquipe', () => {
  const totaux = () => within(screen.getByRole('list', { name: 'Ordinateurs par local' }))
    .getAllByRole('listitem').map(li => li.textContent);
  // « Équipes » est aussi le nom d'un bouton : on cible le libellé de la carte
  const carte = (titre) => screen.getAllByText(titre)
    .find(el => el.classList.contains('count-equipe-stat-label'))
    .closest('.count-equipe-stat-card').textContent;

  test('le Stock est sorti des équipes et le pôle additionne ses équipes', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('OPTIQUE / Sata', 'BNI', 5), ligne('OPTIQUE / Mirado', 'BNI', 3),
      ligne('JURIDIQUE', 'BNI', 6), ligne('Stock', 'RESERVE', 4),
    ]);
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    expect(carte('Disponibles en stock')).toContain('4');
    expect(carte('Équipes')).toBe('Équipes3hors Stock · 14 PC affectés');
    expect(carte('Service le mieux équipé')).toContain('OPTIQUE 8 PC');
    expect(carte('Service le mieux équipé')).toContain('2 équipes : Sata 5 · Mirado 3');

    // L'explication suit le choix et cite un exemple tiré des données
    expect(screen.getByText(/Chaque barre = une équipe/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Par service' }));
    expect(screen.getByText(/Chaque barre = un service/)).toBeInTheDocument();
    expect(screen.getByText('OPTIQUE = Sata + Mirado')).toBeInTheDocument();
  });

  test('un clic sur un local filtre le dashboard, un second clic le retire', async () => {
    fetchCountEquipe.mockResolvedValue([
      ligne('Audit', 'BNI', 3), ligne('Stock', 'BNI', 2), ligne('Paie', 'MADAFIT', 4),
    ]);
    render(<CountEquipe />);
    await screen.findByRole('list', { name: 'Ordinateurs par local' });

    const madafit = screen.getByRole('button', { name: /MADAFIT/ });
    fireEvent.click(madafit);
    expect(madafit).toHaveAttribute('aria-pressed', 'true');
    expect(carte('Disponibles en stock')).toContain('Aucun PC en stock');
    expect(carte('Équipes')).toContain('4 PC affectés');
    // Les totaux des autres locaux restent visibles pour pouvoir changer de local
    expect(totaux()).toEqual(['BNI5 PC', 'MADAFIT4 PC']);

    fireEvent.click(madafit);
    expect(screen.getByRole('button', { name: 'Tous' })).toHaveAttribute('aria-pressed', 'true');
    expect(carte('Disponibles en stock')).toContain('2');
  });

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
