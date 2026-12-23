import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DashboardDisques, { correspond, libelleCapacite, formatPart } from './DashboardDisques';
import { fetchDisques } from '../../services/api';

vi.mock('../../services/api', () => ({ fetchDisques: vi.fn() }));

const pc = (id, ssd_go, hdd_go, extra = {}) => ({
  id_materiels: id, id_n: id, utilisateur: `Utilisateur ${id}`, code_pc: `PC-${id}`, equipe: 'Compta',
  caracteristiques: `Caractéristiques ${id}`, ssd_go, hdd_go,
  configuration: ssd_go && hdd_go ? 'ssd_hdd' : ssd_go ? 'ssd_seul' : hdd_go ? 'hdd_seul' : 'inconnue',
  ssd_douteux: false, hdd_douteux: false, a_verifier: [], ...extra,
});

const reponse = {
  total_pc: 4,
  indicateurs: { ssd: 3, hdd: 3, disques: 6, a_verifier: 1, hdd_principal: 1 },
  configurations: { ssd_seul: 1, ssd_hdd: 2, hdd_seul: 1, inconnue: 1 },
  capacites: [
    { type: 'SSD', rang: 'premier', capacite_go: 120, libelle: 'SSD 120 Go', pc: 1 },
    { type: 'SSD', rang: 'premier', capacite_go: 250, libelle: 'SSD 250 Go', pc: 2 },
    { type: 'HDD', rang: 'premier', capacite_go: 500, libelle: 'HDD 500 Go', pc: 1 },
    { type: 'HDD', rang: 'second', capacite_go: 500, libelle: 'HDD 500 Go', pc: 1 },
  ],
  postes: [
    pc(1, 120, 500),
    pc(2, 250, 500000, { hdd_douteux: true, a_verifier: ['HDD de 500 To : capacité improbable, à vérifier'] }),
    pc(3, 250, null),
    pc(4, null, null),
    pc(5, null, 500),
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

  test('formatPart : « < 1 % » au lieu de « 0 % »', () => {
    expect(formatPart(2, 438)).toBe('< 1 %');
    expect(formatPart(0, 438)).toBe('0 %');
    expect(formatPart(243, 438)).toBe('55 %');
  });

  test('barres HDD : premier disque (sans SSD) ou second disque (avec SSD)', () => {
    const second = { type: 'capacite', disque: 'HDD', rang: 'second', valeur: 500 };
    const premier = { type: 'capacite', disque: 'HDD', rang: 'premier', valeur: 500 };
    expect(correspond(second, reponse.postes[0])).toBe(true);
    expect(correspond(second, reponse.postes[4])).toBe(false);
    expect(correspond(premier, reponse.postes[4])).toBe(true);
    expect(correspond(premier, reponse.postes[0])).toBe(false);
  });
});

describe('DashboardDisques', () => {
  test('liste des PC cachée au départ ; lien vers les PC avec un disque dur', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);

    expect(await screen.findByText('Configuration des PC')).toBeTruthy();
    expect(screen.getByTitle('4 PC analysés')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'voir les 3 PC avec un disque dur' }));
    expect(lignes()).toEqual(['1', '2', '5']);
    expect(screen.getByText(/capacité improbable/)).toBeTruthy();
  });

  test('recliquer sur le même élément ou sur × referme la liste', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);
    await screen.findByText('Configuration des PC');

    const ligne250 = screen.getByLabelText('SSD premier disque 250 Go : 2 PC');
    fireEvent.click(ligne250);
    expect(lignes()).toEqual(['2', '3']);
    expect(ligne250.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(ligne250);
    expect(screen.queryByRole('table')).toBeNull();
    expect(ligne250.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByText('Disque non renseigné').closest('button'));
    expect(lignes()).toEqual(['4']);
    fireEvent.click(screen.getByLabelText('Fermer la liste des PC'));
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('la barre, les configurations et les capacités à vérifier filtrent la liste', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);
    await screen.findByText('Configuration des PC');

    fireEvent.click(screen.getByLabelText('Barre — SSD + HDD : 2 PC'));
    expect(lignes()).toEqual(['1', '2']);

    fireEvent.click(screen.getByText('SSD comme disque principal').closest('button'));
    expect(lignes()).toEqual(['1', '2', '3']);
    expect(screen.getByText('SSD comme disque principal').closest('.dparc-priorite').textContent).toMatch(/3/);

    fireEvent.click(screen.getByLabelText('SSD + HDD : 2 PC'));
    expect(lignes()).toEqual(['1', '2']);

    fireEvent.click(screen.getByLabelText('SSD seul : 1 PC'));
    expect(lignes()).toEqual(['3']);

    fireEvent.click(screen.getByText('Disque non renseigné').closest('button'));
    expect(lignes()).toEqual(['4']);

    fireEvent.click(screen.getByText(/Capacités à vérifier/).closest('button'));
    expect(lignes()).toEqual(['2']);

    fireEvent.click(screen.getByText('HDD comme disque principal').closest('button'));
    expect(lignes()).toEqual(['5']);
  });

  test('« Capacités à vérifier » masqué quand il n\'y en a pas', async () => {
    fetchDisques.mockResolvedValue({ ...reponse, indicateurs: { ...reponse.indicateurs, a_verifier: 0 } });
    render(<DashboardDisques />);
    await screen.findByText('Configuration des PC');
    expect(screen.queryByText(/Capacités à vérifier/)).toBeNull();
  });

  test('deux blocs : premier disque (SSD puis HDD sans SSD) et second disque HDD', async () => {
    fetchDisques.mockResolvedValue(reponse);
    render(<DashboardDisques />);
    await screen.findByText('Configuration des PC');

    expect(screen.getByRole('heading', { name: /^Premier disque \(4 PC\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /HDD — sans SSD \(1 PC\)/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Second disque — HDD \(1 PC\)/ })).toBeTruthy();
    expect(screen.queryByText(/SSD de 128 Go/)).toBeNull();

    fireEvent.click(screen.getByLabelText('SSD premier disque 250 Go : 2 PC'));
    expect(lignes()).toEqual(['2', '3']);

    fireEvent.click(screen.getByLabelText('HDD premier disque 500 Go : 1 PC'));
    expect(lignes()).toEqual(['5']);
    expect(screen.getByRole('heading', { name: /HDD de 500 Go comme disque principal/ })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('HDD second disque 500 Go : 1 PC'));
    expect(lignes()).toEqual(['1']);
  });

  test('erreur : bouton Réessayer', async () => {
    fetchDisques.mockRejectedValueOnce(new Error('Serveur indisponible')).mockResolvedValueOnce(reponse);
    render(<DashboardDisques />);

    expect(await screen.findByText(/Serveur indisponible/)).toBeTruthy();
    fireEvent.click(screen.getByText('Réessayer'));
    expect(await screen.findByText('Configuration des PC')).toBeTruthy();
  });
});
