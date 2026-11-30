import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import dayjs from 'dayjs';
import HistoriqueArriveesChart from './HistoriqueArriveesChart';
import { getHistoriqueArrivees } from '../../services/api';

vi.mock('react-apexcharts', () => ({ default: () => null }));
vi.mock('../../services/api', () => ({ getHistoriqueArrivees: vi.fn() }));

// Forme renvoyée par GET /api/historique_arrive (ordre : date décroissante)
const ligne = (id_arrivage, id_produit, quantite_arrivee, date, extra = {}) => ({
    id_arrivage,
    id_produit,
    quantite_arrivee,
    date_arrivee: date,
    nom_produit: `Produit ${id_produit}`,
    quantite_en_stock: 0,
    ancienne_quantite_stock: null,
    seuil_alerte: null,
    ...extra,
});

beforeEach(() => vi.clearAllMocks());

describe('HistoriqueArriveesChart', () => {
    // Le composant filtre sur la vraie date du jour (période par défaut : 30 jours)
    const recent = dayjs().subtract(1, 'day').toISOString();

    test('utilise les données de la page parente sans rappeler l\'API', () => {
        render(<HistoriqueArriveesChart data={[ligne(1, 1, 7, recent), ligne(2, 1, -2, recent)]} />);
        expect(getHistoriqueArrivees).not.toHaveBeenCalled();
        expect(screen.getByText('Entrées').previousSibling).toHaveTextContent('7');
        expect(screen.getByText('Sorties').previousSibling).toHaveTextContent('2');
    });

    test('affiche le chargement de la page parente', () => {
        render(<HistoriqueArriveesChart data={[]} loading />);
        expect(screen.getByText('Chargement des données...')).toBeInTheDocument();
    });

    test('sans prop data (accueil), charge lui-même l\'historique', async () => {
        getHistoriqueArrivees.mockResolvedValue([ligne(1, 1, 4, recent)]);
        render(<HistoriqueArriveesChart />);
        await waitFor(() => expect(screen.getByText('Entrées').previousSibling).toHaveTextContent('4'));
        expect(getHistoriqueArrivees).toHaveBeenCalledTimes(1);
    });

    test('version complète : activité, classement, courbe et seuils, sans lien', () => {
        render(<HistoriqueArriveesChart data={[ligne(1, 1, 7, recent)]} />);
        expect(screen.getByText('Activité sur la période')).toBeInTheDocument();
        expect(screen.getByText('Entrées et sorties par jour')).toBeInTheDocument();
        expect(screen.getByText('Stock restant en jours')).toBeInTheDocument();
        expect(screen.getByText('Top des produits par entrées')).toBeInTheDocument();
        expect(screen.getByText('Évolution du stock')).toBeInTheDocument();
        expect(screen.getByText("Produits sous le seuil d'alerte")).toBeInTheDocument();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    test('version compacte : KPI, stock restant et seuils seulement, lien vers la page complète', () => {
        render(
            <MemoryRouter>
                <HistoriqueArriveesChart compact data={[ligne(1, 1, 7, recent)]} />
            </MemoryRouter>
        );
        expect(screen.queryByText('Activité sur la période')).not.toBeInTheDocument();
        expect(screen.queryByText('Top des produits par entrées')).not.toBeInTheDocument();
        expect(screen.queryByText('Évolution du stock')).not.toBeInTheDocument();
        expect(screen.getByText('Stock restant en jours')).toBeInTheDocument();
        expect(screen.getByText("Produits sous le seuil d'alerte")).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Classement et évolution du stock/ }))
            .toHaveAttribute('href', '/HistoriqueArrivees');
    });

    test('version compacte sans données (pas de droit stock) : pas de lien', () => {
        render(<MemoryRouter><HistoriqueArriveesChart compact data={[]} /></MemoryRouter>);
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    test('stock restant : rythme de la période et produits sans sortie signalés', () => {
        render(<HistoriqueArriveesChart data={[
            ligne(1, 1, -3, recent, { quantite_en_stock: 2 }),
            ligne(2, 2, 5, recent, { quantite_en_stock: 5 }),
        ]} />);
        expect(screen.getByText(
            'Au rythme des sorties des 30 derniers jours - 1 produit(s) sans sortie non affiché(s)'
        )).toBeInTheDocument();
    });

    test('affiche l\'erreur de chargement', async () => {
        getHistoriqueArrivees.mockRejectedValue(new Error('réseau'));
        render(<HistoriqueArriveesChart />);
        expect(await screen.findByText(/Impossible de charger les données : réseau/)).toBeInTheDocument();
    });
});
