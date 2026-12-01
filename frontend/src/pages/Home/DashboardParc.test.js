import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DashboardParc, { correspond } from './DashboardParc';
import { fetchEtatParc } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ fetchEtatParc: vi.fn() }));

const pc = (id, priorite, extra = {}) => ({
  id_materiels: id, id_n: id, utilisateur: `Utilisateur ${id}`, code_pc: `PC-${id}`, equipe: 'Compta',
  caracteristiques: `Caractéristiques ${id}`, priorite, raisons: [], compatible_win11: true,
  ram_go: 8, ssd_go: 250, hdd_go: null, generation: 8, groupe: 'Intel 8e', ...extra,
});

const reponse = {
  total: 4,
  indicateurs: { non_compatibles_win11: 2, ssd_petit: 1, ram_faible: 1, a_completer: 0 },
  par_priorite: { remplacer: 1, remplacer_ensuite: 1, mettre_a_niveau: 1, a_completer: 0, ok: 1 },
  par_processeur: [],
  postes: [
    pc(1, 'remplacer', { compatible_win11: false, ram_go: 4, generation: 4, groupe: 'Intel 4e',
      raisons: ['Processeur Intel 4e génération, non pris en charge par Windows 11', '4 Go de RAM'] }),
    pc(2, 'remplacer_ensuite', { compatible_win11: false, generation: 7, groupe: 'Intel 7e' }),
    pc(3, 'mettre_a_niveau', { ssd_go: 120, raisons: ['SSD de 120 Go'] }),
    pc(4, 'ok'),
  ],
};

const lignes = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
  .map(r => r.querySelector('td').textContent);

beforeEach(() => vi.clearAllMocks());

describe('correspond', () => {
  test('les filtres reprennent les seuils du serveur', () => {
    expect(correspond({ type: 'ssd' }, { ssd_go: 128 })).toBe(true);
    expect(correspond({ type: 'ssd' }, { ssd_go: 250 })).toBe(false);
    expect(correspond({ type: 'ssd' }, { ssd_go: null })).toBe(false);
    expect(correspond({ type: 'ram' }, { ram_go: 4 })).toBe(true);
    expect(correspond({ type: 'win11' }, { compatible_win11: null })).toBe(false);
    expect(correspond({ type: 'groupe', groupe: 'Intel 4e', valeur: 'remplacer' }, { groupe: 'Intel 4e', priorite: 'remplacer' })).toBe(true);
    expect(correspond({ type: 'groupe', groupe: 'Intel 4e', valeur: 'remplacer' }, { groupe: 'Intel 4e', priorite: 'ok' })).toBe(false);
  });
});

describe('DashboardParc', () => {
  test('affiche les chiffres clés et, par défaut, les PC à remplacer en priorité avec la raison', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);

    expect(await screen.findByText('PC non compatibles Windows 11')).toBeTruthy();
    expect(screen.getByText(/4 PC analysés/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /À remplacer en priorité \(1\)/ })).toBeTruthy();
    expect(lignes()).toEqual(['1']);
    expect(screen.getByText(/4 Go de RAM$/)).toBeTruthy();
  });

  test('un clic sur un chiffre clé ou une priorité filtre la liste', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('PC non compatibles Windows 11');

    fireEvent.click(screen.getByText('PC non compatibles Windows 11').closest('button'));
    expect(lignes()).toEqual(['1', '2']);

    fireEvent.click(screen.getByText('SSD de 128 Go ou moins').closest('button'));
    expect(lignes()).toEqual(['3']);

    const boutonOK = screen.getByText('OK').closest('button');
    fireEvent.click(boutonOK);
    expect(lignes()).toEqual(['4']);
    expect(boutonOK.getAttribute('aria-pressed')).toBe('true');
  });

  test('catégorie vide : message à la place du tableau', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('Fiches à compléter');

    fireEvent.click(screen.getByText('Fiches à compléter').closest('button'));
    expect(screen.getByText('Aucun PC dans cette catégorie.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('erreur : message et bouton Réessayer qui relance le chargement', async () => {
    fetchEtatParc.mockRejectedValueOnce(new Error('Serveur indisponible')).mockResolvedValueOnce(reponse);
    render(<DashboardParc />);

    expect(await screen.findByText(/Serveur indisponible/)).toBeTruthy();
    fireEvent.click(screen.getByText('Réessayer'));
    expect(await screen.findByText('PC non compatibles Windows 11')).toBeTruthy();
    expect(fetchEtatParc).toHaveBeenCalledTimes(2);
  });
});
