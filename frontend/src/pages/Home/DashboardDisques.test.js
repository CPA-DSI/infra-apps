import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DashboardDisques, { correspond, libelleCapacite } from './DashboardDisques';
import { fetchDisques } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ fetchDisques: vi.fn() }));

const pc = (id, ssd_go, hdd_go, extra = {}) => ({
  id_materiels: id, id_n: id, utilisateur: `Utilisateur ${id}`, code_pc: `PC-${id}`, equipe: 'Compta',
  caracteristiques: `Caractéristiques ${id}`, ssd_go, hdd_go,
  configuration: ssd_go && hdd_go ? 'ssd_hdd' : ssd_go ? 'ssd_seul' : hdd_go ? 'hdd_seul' : 'inconnue',
  ssd_douteux: false, hdd_douteux: false, a_verifier: [], ...extra,
});

const reponse = {
  total_pc: 4,
  indicateurs: { ssd: 3, hdd: 2, disques: 5, a_verifier: 1 },
  configurations: { ssd_seul: 1, ssd_hdd: 2, hdd_seul: 0, inconnue: 1 },
  capacites: [],
  postes: [
    pc(1, 120, 500),
    pc(2, 250, 500000, { hdd_douteux: true, a_verifier: ['HDD de 500 To : capacité improbable, à vérifier'] }),
    pc(3, 250, null),
    pc(4, null, null),
  ],
};

const lignes = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
  .map(r => r.querySelector('td').textContent);

beforeEach(() => vi.clearAllMocks());

describe('utilitaires', () => {
  test('libelleCapacite', () => {
    expect(libelleCapacite(120)).toBe('120 Go');
    expect(libelleCapacite(1000)).toBe('1 To');
    expect(libelleCapacite(null)).toBe('—');
  });

  test('une capacité douteuse ne correspond à aucune barre de capacité', () => {
    const douteux = reponse.postes[1];
    expect(correspond({ type: 'hdd' }, douteux)).toBe(true);
    expect(correspond({ type: 'capacite', disque: 'HDD', valeur: 500000 }, douteux)).toBe(false);
    expect(correspond({ type: 'capacite', disque: 'HDD', valeur: 500 }, reponse.postes[0])).toBe(true);
  });
});

describe('DashboardDisques', () => {
  test('affiche les chiffres clés et, par défaut, les PC avec un disque dur', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);

    expect(await screen.findByText('HDD (disques durs)')).toBeTruthy();
    expect(screen.getByText(/5 disques sur 4 PC/)).toBeTruthy();
    expect(lignes()).toEqual(['1', '2']);
    expect(screen.getByText(/capacité improbable/)).toBeTruthy();
  });

  test('les chiffres clés et les configurations filtrent la liste', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);
    await screen.findByText('HDD (disques durs)');

    fireEvent.click(screen.getByText('SSD', { selector: '.dparc-indicateur-libelle' }).closest('button'));
    expect(lignes()).toEqual(['1', '2', '3']);

    fireEvent.click(screen.getByText('SSD seul').closest('button'));
    expect(lignes()).toEqual(['3']);

    fireEvent.click(screen.getByText('Disque non renseigné').closest('button'));
    expect(lignes()).toEqual(['4']);

    fireEvent.click(screen.getByText('Capacités à vérifier').closest('button'));
    expect(lignes()).toEqual(['2']);
  });

  test('erreur : bouton Réessayer', async () => {
    fetchDisques.mockRejectedValueOnce(new Error('Serveur indisponible')).mockResolvedValueOnce(reponse);
    render(<DashboardDisques />);

    expect(await screen.findByText(/Serveur indisponible/)).toBeTruthy();
    fireEvent.click(screen.getByText('Réessayer'));
    expect(await screen.findByText('HDD (disques durs)')).toBeTruthy();
  });
});
