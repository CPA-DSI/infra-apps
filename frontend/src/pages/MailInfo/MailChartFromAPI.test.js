import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MailChartFromAPI, { ACTUALISATION_MS } from './MailChartFromAPI';
import { fetchUsers } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ fetchUsers: vi.fn() }));

const user = (id_n, emails, nom, is_active = true) => ({
  id_n,
  role: 'USER',
  is_active,
  emails,
  materiel: nom ? { utilisateur: nom } : undefined,
});
const email = (is_primary, is_verified) => ({ is_primary, is_verified });

const afficher = () => render(<MemoryRouter><MailChartFromAPI /></MemoryRouter>);
const ligne = (label) => screen.getByText(label).closest('.mailchart-issue-row');
const liens = (container) => [...container.querySelectorAll('.mailchart-issue-users a')]
  .map((a) => [a.textContent, a.getAttribute('href')]);

describe('MailChartFromAPI', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.useRealTimers());

  it('affiche un état vide au lieu de données inventées quand l\'API ne renvoie rien', async () => {
    fetchUsers.mockResolvedValue([]);
    afficher();
    expect(await screen.findByText('Aucun utilisateur enregistré.')).toBeInTheDocument();
  });

  it('compte les anomalies et les utilisateurs distincts, avec un lien vers MailInfo', async () => {
    fetchUsers.mockResolvedValue([
      user(1, [email(true, true)], 'Alice'),
      user(2, [email(true, false)], 'Bob'),
      user(3, [], 'Chloé'),
      user(4, [email(false, true)]),
      // Deux anomalies pour la même personne : plusieurs principaux, dont un non vérifié
      user(5, [email(true, true), email(true, false)], 'Eve'),
    ]);
    const { container } = afficher();
    await screen.findByText('À traiter');

    expect(screen.getByText('5 anomalies · 4 utilisateurs')).toBeInTheDocument();
    expect(ligne('Email principal non vérifié')).toHaveTextContent('2');
    expect(ligne('Aucun email principal')).toHaveTextContent('1');
    expect(ligne('Plusieurs emails principaux')).toHaveTextContent('1');

    expect(liens(container)).toEqual([
      ['Bob', '/MailInfo?recherche=Bob'],
      ['Eve', '/MailInfo?recherche=Eve'],
      ['Chloé', '/MailInfo?recherche=Chlo%C3%A9'],
      ['N° 4', '/MailInfo?recherche=4'],
      ['Eve', '/MailInfo?recherche=Eve'],
    ]);
  });

  it('exclut les comptes désactivés des statistiques et des anomalies', async () => {
    fetchUsers.mockResolvedValue([
      user(1, [email(true, true)], 'Alice'),
      user(2, [], 'Ancien', false),
    ]);
    afficher();
    expect(await screen.findByText('Rien à signaler')).toBeInTheDocument();
    expect(screen.getByText('1 utilisateur actif · 1 email · 1 compte désactivé exclu')).toBeInTheDocument();
  });

  it('garde les données affichées si l\'actualisation échoue', async () => {
    fetchUsers.mockResolvedValueOnce([user(1, [email(true, true)], 'Alice')]);
    afficher();
    await screen.findByText('Rien à signaler');

    fetchUsers.mockRejectedValueOnce(new Error('Serveur indisponible'));
    fireEvent.click(screen.getByLabelText('Actualiser'));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Serveur indisponible'));
    expect(screen.getByRole('alert')).toHaveTextContent('Dernières données :');
    expect(screen.getByText('Rien à signaler')).toBeInTheDocument();
  });

  it('s\'actualise automatiquement toutes les 5 minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchUsers.mockResolvedValue([user(1, [email(true, true)], 'Alice')]);
    afficher();
    await screen.findByText('Rien à signaler');
    expect(fetchUsers).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(ACTUALISATION_MS); });
    expect(fetchUsers).toHaveBeenCalledTimes(2);
  });
});
