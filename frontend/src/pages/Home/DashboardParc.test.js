import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DashboardParc, { correspond } from './DashboardParc';
import { fetchEtatParc } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ fetchEtatParc: vi.fn() }));

const pc = (id, priorite, extra = {}) => ({
  id_materiels: id, id_n: id, utilisateur: `Utilisateur ${id}`, code_pc: `PC-${id}`, equipe: 'Compta',
  caracteristiques: `Caractéristiques ${id}`, priorite, raisons: [], compatible_win11: true,
  ram_go: 8, ssd_go: 250, hdd_go: null, generation: 8, groupe: 'Intel 8e',
  systeme: 'Windows 11', systeme_deduit: false, batterie: null, ...extra,
});

const reponse = {
  total: 7,
  indicateurs: {
    non_compatibles_win11: 3, sous_windows10: 4, ssd_petit: 1, ram_faible: 1, batterie_faible: 1, a_completer: 0,
  },
  equipes: ['Compta', 'RH'],
  par_priorite: { remplacer: 1, remplacer_ensuite: 1, non_compatible_win11: 1, migrer_win11: 1, mettre_a_niveau: 1, a_completer: 0, ok: 2 },
  par_processeur: [],
  postes: [
    pc(1, 'remplacer', { compatible_win11: false, ram_go: 4, generation: 4, groupe: 'Intel 4e',
      systeme: 'Windows 10', systeme_deduit: true,
      raisons: ['Processeur Intel 4e génération, non pris en charge par Windows 11', '4 Go de RAM'] }),
    pc(2, 'remplacer_ensuite', { compatible_win11: false, generation: 7, groupe: 'Intel 7e',
      systeme: 'Windows 10', systeme_deduit: true }),
    pc(7, 'non_compatible_win11', { compatible_win11: false, generation: 6, groupe: 'Intel 6e', systeme: 'Windows 10' }),
    pc(5, 'migrer_win11', { systeme: 'Windows 10' }),
    pc(3, 'mettre_a_niveau', { ssd_go: 120, batterie: 'hs', raisons: ['SSD de 120 Go', 'Batterie à remplacer (0H)'] }),
    pc(4, 'ok'),
    pc(6, 'ok', { systeme: 'Windows 11', systeme_deduit: true }),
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
    expect(correspond({ type: 'win10' }, { systeme: 'Windows 10' })).toBe(true);
    expect(correspond({ type: 'win10' }, { systeme: 'Windows 11' })).toBe(false);
    expect(correspond({ type: 'batterie' }, { batterie: 'hs' })).toBe(true);
    expect(correspond({ type: 'batterie' }, { batterie: 'faible' })).toBe(true);
    expect(correspond({ type: 'batterie' }, { batterie: null })).toBe(false);
    expect(correspond({ type: 'groupe', groupe: 'Intel 4e', valeur: 'remplacer' }, { groupe: 'Intel 4e', priorite: 'remplacer' })).toBe(true);
    expect(correspond({ type: 'groupe', groupe: 'Intel 4e', valeur: 'remplacer' }, { groupe: 'Intel 4e', priorite: 'ok' })).toBe(false);
  });
});

describe('DashboardParc', () => {
  test('affiche les chiffres clés ; la liste est cachée jusqu\'au clic', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);

    expect(await screen.findByText('PC non compatibles Windows 11')).toBeTruthy();
    expect(screen.getByTitle('7 PC analysés')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'voir le PC à remplacer en priorité' }));
    expect(screen.getByRole('heading', { name: /À remplacer en priorité \(1\)/ })).toBeTruthy();
    expect(lignes()).toEqual(['1']);
    expect(screen.getByText(/4 Go de RAM$/)).toBeTruthy();
  });

  test('un clic sur un chiffre clé ou une priorité filtre la liste', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('PC non compatibles Windows 11');

    fireEvent.click(screen.getByText('PC non compatibles Windows 11').closest('button'));
    expect(lignes()).toEqual(['1', '2', '7']);

    fireEvent.click(screen.getByText('Non compatible Windows 11', { selector: '.dparc-priorite-libelle' }).closest('button'));
    expect(lignes()).toEqual(['7']);

    fireEvent.click(screen.getByText('SSD de 128 Go ou moins').closest('button'));
    expect(lignes()).toEqual(['3']);

    const boutonOK = screen.getByText('OK').closest('button');
    fireEvent.click(boutonOK);
    expect(lignes()).toEqual(['4', '6']);
    expect(boutonOK.getAttribute('aria-pressed')).toBe('true');
  });

  test('un second clic sur le même élément ou le bouton × referme la liste', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('PC non compatibles Windows 11');

    const carte = screen.getByText('PC non compatibles Windows 11').closest('button');
    fireEvent.click(carte);
    expect(lignes()).toEqual(['1', '2', '7']);
    fireEvent.click(carte);
    expect(screen.queryByRole('table')).toBeNull();
    expect(carte.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByText('À migrer vers Windows 11').closest('button'));
    expect(lignes()).toEqual(['5']);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer la liste des PC' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/pour afficher la liste des PC/)).toBeTruthy();
  });

  test('Windows 10 : PC à migrer et PC encore sous Windows 10', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('PC encore sous Windows 10');

    fireEvent.click(screen.getByText('À migrer vers Windows 11').closest('button'));
    expect(lignes()).toEqual(['5']);

    fireEvent.click(screen.getByText('PC encore sous Windows 10').closest('button'));
    expect(lignes()).toEqual(['1', '2', '7', '5']);
    // Système non saisi : la colonne indique qu'il est déduit du processeur.
    expect(within(screen.getByRole('table')).getAllByText('(déduit)')).toHaveLength(2);
  });

  test('« Batteries faibles » liste les PC concernés avec la raison', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('Batteries faibles');

    fireEvent.click(screen.getByText('Batteries faibles').closest('button'));
    expect(lignes()).toEqual(['3']);
    expect(screen.getByText(/Batterie à remplacer \(0H\)/)).toBeTruthy();
  });

  test('le choix d\'une équipe recharge l\'état du parc pour cette équipe', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('PC non compatibles Windows 11');
    expect(fetchEtatParc).toHaveBeenLastCalledWith('');

    const reponseCompta = { ...reponse, total: 2, postes: reponse.postes.slice(0, 2) };
    fetchEtatParc.mockResolvedValue(reponseCompta);
    fireEvent.change(screen.getByLabelText('Équipe'), { target: { value: 'Compta' } });

    expect(fetchEtatParc).toHaveBeenLastCalledWith('Compta');
    expect(await screen.findByTitle('2 PC analysés')).toBeTruthy();
    expect(screen.getByText(/dans l'équipe Compta/)).toBeTruthy();
    expect(screen.getByLabelText('Équipe').value).toBe('Compta');
  });

  test('catégorie vide : message à la place du tableau', async () => {
    fetchEtatParc.mockResolvedValue({ ...reponse, postes: reponse.postes.filter(p => p.priorite !== 'mettre_a_niveau') });
    render(<DashboardParc />);
    fireEvent.click((await screen.findByText('À mettre à niveau')).closest('button'));
    expect(screen.getByText('Aucun PC dans cette catégorie.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('pas de carte « À compléter » ni « Fiches à compléter »', async () => {
    fetchEtatParc.mockResolvedValue(reponse);
    render(<DashboardParc />);
    await screen.findByText('Batteries faibles');
    expect(screen.queryByText('Fiches à compléter')).toBeNull();
    expect(screen.queryByText('À compléter')).toBeNull();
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
