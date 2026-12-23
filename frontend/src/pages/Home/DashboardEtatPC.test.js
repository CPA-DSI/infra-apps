import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DashboardEtatPC, { correspond } from './DashboardEtatPC';
import { fetchEtatPhysique } from '../../services/api';

vi.mock('../../services/api', () => ({ fetchEtatPhysique: vi.fn() }));

const pc = (id, etat, extra = {}) => ({
  id_materiels: id, id_n: id, utilisateur: `Utilisateur ${id}`, code_pc: `PC-${id}`, equipe: 'Compta',
  etat_pc: etat, etat, age: 4, tranche_age: '3_5', etat_batterie: null, batterie: null, action: null, ...extra,
});

const tranche = (cle, libelle, comptes) => ({
  tranche: cle, libelle, tres_bon: 0, bon: 0, moyen: 0, mauvais: 0, hs: 0, non_renseigne: 0, ...comptes,
  total: Object.values(comptes).reduce((a, b) => a + b, 0),
});

const reponse = {
  total: 5,
  indice_sante: 50,
  indicateurs: { a_intervenir: 2, hs: 1, mauvais: 1, batterie_hs: 1, batterie_faible: 0, non_renseigne: 1 },
  equipes: ['Compta', 'RH'],
  par_etat: { tres_bon: 1, bon: 0, moyen: 0, mauvais: 1, hs: 1, non_renseigne: 1, },
  par_equipe: [
    { equipe: 'Compta', total: 3, tres_bon: 0, bon: 0, moyen: 0, mauvais: 1, hs: 1, non_renseigne: 1, indice: 13 },
    { equipe: 'RH', total: 1, tres_bon: 1, bon: 0, moyen: 0, mauvais: 0, hs: 0, non_renseigne: 0, indice: 100 },
  ],
  par_age: [
    tranche('moins_3', 'Moins de 3 ans', { tres_bon: 1 }),
    tranche('3_5', '3 à 5 ans', { mauvais: 1, non_renseigne: 1 }),
    tranche('5_7', '5 à 7 ans', {}),
    tranche('plus_7', '7 ans et plus', { hs: 1 }),
  ],
  postes: [
    pc(1, 'hs', { age: 8, tranche_age: 'plus_7', etat_batterie: '0H', batterie: 'hs', action: 'Sortir du parc et remplacer' }),
    pc(2, 'mauvais', { action: 'Faire diagnostiquer (réparation possible)' }),
    pc(3, 'non_renseigne', { etat_pc: null, action: 'Renseigner l\'état sur la fiche' }),
    pc(4, 'tres_bon', { equipe: 'RH', age: 1, tranche_age: 'moins_3' }),
  ],
};

// Numéros des PC de la liste (le tableau équipes × état est un autre tableau).
const lignes = () => within(document.querySelector('.dparc-table'))
  .getAllByRole('row').slice(1).map(r => r.querySelector('td').textContent);

beforeEach(() => vi.clearAllMocks());

describe('correspond', () => {
  test('filtres par état, équipe, âge et batterie', () => {
    expect(correspond({ type: 'intervenir' }, { etat: 'hs' })).toBe(true);
    expect(correspond({ type: 'intervenir' }, { etat: 'moyen' })).toBe(false);
    expect(correspond({ type: 'etat', valeur: 'bon' }, { etat: 'bon' })).toBe(true);
    expect(correspond({ type: 'batterie' }, { batterie: 'faible' })).toBe(false);
    expect(correspond({ type: 'equipe', equipe: 'Sans équipe', valeur: 'hs' }, { equipe: null, etat: 'hs' })).toBe(true);
    expect(correspond({ type: 'age', tranche: 'plus_7' }, { tranche_age: 'plus_7' })).toBe(true);
    expect(correspond({ type: 'age_etat', tranche: '3_5', valeur: 'bon' }, { tranche_age: '3_5', etat: 'bon' })).toBe(true);
    expect(correspond({ type: 'age_etat', tranche: '3_5', valeur: 'bon' }, { tranche_age: '3_5', etat: 'moyen' })).toBe(false);
    expect(correspond({ type: 'hors_service' }, { etat: 'mauvais', hors_service: true })).toBe(true);
    expect(correspond({ type: 'hors_service' }, { etat: 'mauvais', hors_service: false })).toBe(false);
    expect(correspond({ type: 'mauvais' }, { etat: 'mauvais', hors_service: true })).toBe(false);
    expect(correspond({ type: 'mauvais' }, { etat: 'mauvais', hors_service: false })).toBe(true);
  });
});

describe('DashboardEtatPC', () => {
  test('affiche l\'indice et les chiffres clés ; la liste est cachée jusqu\'au clic', async () => {
    fetchEtatPhysique.mockResolvedValue(reponse);
    render(<DashboardEtatPC />);

    expect(await screen.findByText('Indice de santé')).toBeTruthy();
    expect(screen.getByTitle('5 PC analysés')).toBeTruthy();
    expect(screen.getByText('2 PC à intervenir')).toBeTruthy();
    expect(document.querySelector('.dparc-table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'voir les 2 PC à intervenir' }));
    expect(screen.getByRole('heading', { name: /PC à intervenir \(HS ou en mauvais état\) \(2\)/ })).toBeTruthy();
    expect(lignes()).toEqual(['1', '2']);
    expect(screen.getByText('Sortir du parc et remplacer')).toBeTruthy();
    expect(screen.getByText(/regroupent 1 des 2 PC/)).toBeTruthy();
  });

  test('un clic sur un chiffre clé, un état, une case ou une tranche d\'âge filtre la liste', async () => {
    fetchEtatPhysique.mockResolvedValue(reponse);
    render(<DashboardEtatPC />);
    await screen.findByText('Indice de santé');

    fireEvent.click(screen.getByText('Batteries à remplacer').closest('button'));
    expect(lignes()).toEqual(['1']);

    const boutonTresBon = screen.getByText('Très bon', { selector: '.dparc-priorite-libelle' }).closest('button');
    fireEvent.click(boutonTresBon);
    expect(lignes()).toEqual(['4']);
    expect(boutonTresBon.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByLabelText('Compta — Non renseigné : 1 PC'));
    expect(lignes()).toEqual(['3']);
    expect(screen.getByRole('heading', { name: /Compta — Non renseigné \(1\)/ })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('7 ans et plus : 1 PC'));
    expect(lignes()).toEqual(['1']);

    fireEvent.click(screen.getByLabelText('3 à 5 ans — Mauvais : 1 PC'));
    expect(lignes()).toEqual(['2']);
    expect(screen.getByRole('heading', { name: /PC — 3 à 5 ans — Mauvais \(1\)/ })).toBeTruthy();
  });

  test('un second clic sur le même élément ou le bouton × referme la liste', async () => {
    fetchEtatPhysique.mockResolvedValue(reponse);
    render(<DashboardEtatPC />);
    await screen.findByText('Indice de santé');

    const batteries = screen.getByText('Batteries à remplacer').closest('button');
    fireEvent.click(batteries);
    expect(lignes()).toEqual(['1']);
    fireEvent.click(batteries);
    expect(document.querySelector('.dparc-table')).toBeNull();
    expect(batteries.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByLabelText('7 ans et plus : 1 PC'));
    expect(lignes()).toEqual(['1']);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer la liste des PC' }));
    expect(document.querySelector('.dparc-table')).toBeNull();
    expect(screen.getByText(/pour afficher la liste des PC/)).toBeTruthy();
  });

  test('cases vides et tranche d\'âge vide non cliquables', async () => {
    fetchEtatPhysique.mockResolvedValue(reponse);
    render(<DashboardEtatPC />);
    await screen.findByText('Indice de santé');

    expect(screen.getByLabelText('RH — HS : 0 PC').disabled).toBe(true);
    expect(screen.getByLabelText('5 à 7 ans : 0 PC').disabled).toBe(true);
    expect(screen.queryByText('Date inconnue')).toBeNull();
  });

  test('le choix d\'une équipe recharge les données pour cette équipe', async () => {
    fetchEtatPhysique.mockResolvedValue(reponse);
    render(<DashboardEtatPC />);
    await screen.findByText('Indice de santé');
    expect(fetchEtatPhysique).toHaveBeenLastCalledWith('');

    fetchEtatPhysique.mockResolvedValue({ ...reponse, total: 1, par_equipe: reponse.par_equipe.slice(1), postes: reponse.postes.slice(3) });
    fireEvent.change(screen.getByLabelText('Équipe'), { target: { value: 'RH' } });

    expect(fetchEtatPhysique).toHaveBeenLastCalledWith('RH');
    expect(await screen.findByTitle('1 PC analysés')).toBeTruthy();
  });

  test('erreur : message et bouton Réessayer', async () => {
    fetchEtatPhysique.mockRejectedValueOnce(new Error('Serveur indisponible')).mockResolvedValueOnce(reponse);
    render(<DashboardEtatPC />);

    expect(await screen.findByText(/Serveur indisponible/)).toBeTruthy();
    fireEvent.click(screen.getByText('Réessayer'));
    expect(await screen.findByText('Indice de santé')).toBeTruthy();
    expect(fetchEtatPhysique).toHaveBeenCalledTimes(2);
  });
});
