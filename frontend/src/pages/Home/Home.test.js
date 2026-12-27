import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Home from './Home';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'ADMIN' } }) }));
vi.mock('./HomeSynthese', () => ({ default: () => <p>Synthèse</p> }));
vi.mock('./Support', () => ({ default: () => <p>Support</p> }));
vi.mock('./DashboardParc.js', () => ({ default: () => <p>Tableau État du parc</p> }));
vi.mock('./DashboardEtatPC.js', () => ({ default: () => <p>Tableau État physique</p> }));
vi.mock('./DashboardDisques.js', () => ({ default: () => <p>Tableau Disques</p> }));
vi.mock('./DashboardMarque.js', () => ({ default: () => <p>Tableau Marques</p> }));
vi.mock('./DashboardEcran.js', () => ({ default: () => <p>Tableau Écrans</p> }));
vi.mock('./CountEquipe.js', () => ({ default: () => <p>Tableau Par équipe</p> }));
vi.mock('./DashboardDocuments.js', () => ({ default: () => <p>Documents</p> }));
vi.mock('../MailInfo/MailChartFromAPI.js', () => ({ default: () => <p>Mails</p> }));
// Tableaux du Stock : affichent l'année reçue et permettent d'en choisir une autre
const { tableauAnnee } = vi.hoisted(() => ({
  tableauAnnee: (nom) => ({ annee, onAnneeChange }) => (
    <div>
      <p>{nom} {annee}</p>
      <button type="button" onClick={() => onAnneeChange(2024)}>{nom} : passer en 2024</button>
    </div>
  ),
}));
vi.mock('../HistoriqueArrivees/DashboardHistoriqueChart.js', () => ({ default: tableauAnnee('Historique') }));
vi.mock('./DashboardMouvementsProduits.js', () => ({ default: tableauAnnee('Mouvements') }));

const Adresse = () => {
  const { search } = useLocation();
  return <output>{search}</output>;
};

const afficher = (adresse) => render(
  <MemoryRouter initialEntries={[adresse]}>
    <Routes><Route path="/Home" element={<><Home /><Adresse /></>} /></Routes>
  </MemoryRouter>,
);

describe('Home : onglet Parc en sous-onglets', () => {
  test('sans vue, seul le tableau État du parc est affiché', () => {
    afficher('/Home?onglet=parc');
    expect(screen.getByText('Tableau État du parc')).toBeInTheDocument();
    expect(screen.queryByText('Tableau Disques')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'État du parc' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('un clic sur un sous-onglet change le tableau et l\'adresse', () => {
    afficher('/Home?onglet=parc');
    fireEvent.click(screen.getByRole('button', { name: 'Disques' }));
    expect(screen.getByText('Tableau Disques')).toBeInTheDocument();
    expect(screen.queryByText('Tableau État du parc')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('?onglet=parc&vue=disques');
  });

  test('la vue donnée dans l\'adresse est ouverte', () => {
    afficher('/Home?onglet=parc&vue=equipes');
    expect(screen.getByText('Tableau Par équipe')).toBeInTheDocument();
  });

  test('une vue inconnue ouvre État du parc', () => {
    afficher('/Home?onglet=parc&vue=nimporte');
    expect(screen.getByText('Tableau État du parc')).toBeInTheDocument();
  });

  test('les onglets sans vues gardent tous leurs tableaux, sans sous-onglets', () => {
    afficher('/Home?onglet=administration');
    expect(screen.getByText('Mails')).toBeInTheDocument();
    expect(screen.getByText('Documents')).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});

describe('Home : onglet Stock en sous-onglets, année commune', () => {
  const anneeCourante = new Date().getFullYear();

  test('sans vue, seul le Bilan est affiché, sur l\'année en cours', () => {
    afficher('/Home?onglet=stock');
    expect(screen.getByText(`Historique ${anneeCourante}`)).toBeInTheDocument();
    expect(screen.queryByText(/^Mouvements \d+/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bilan des arrivées' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('l\'année choisie suit quand on change de tableau', () => {
    afficher('/Home?onglet=stock');
    fireEvent.click(screen.getByRole('button', { name: 'Historique : passer en 2024' }));
    expect(screen.getByText('Historique 2024')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('?onglet=stock&annee=2024');

    fireEvent.click(screen.getByRole('button', { name: 'Mouvements par produit' }));
    expect(screen.getByText('Mouvements 2024')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('?onglet=stock&vue=mouvements&annee=2024');

    fireEvent.click(screen.getByRole('button', { name: 'Bilan des arrivées' }));
    expect(screen.getByText('Historique 2024')).toBeInTheDocument();
  });

  test('une année invalide dans l\'adresse donne l\'année en cours', () => {
    afficher('/Home?onglet=stock&vue=mouvements&annee=abc');
    expect(screen.getByText(`Mouvements ${anneeCourante}`)).toBeInTheDocument();
  });

  test('l\'année n\'est pas transmise aux tableaux du Parc', () => {
    afficher('/Home?onglet=parc&annee=2024');
    expect(screen.getByText('Tableau État du parc')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Disques' }));
    expect(screen.getByRole('status')).toHaveTextContent('?onglet=parc&vue=disques');
    expect(screen.getByRole('status')).not.toHaveTextContent('annee');
  });
});
