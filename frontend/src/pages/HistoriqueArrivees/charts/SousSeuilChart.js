// SousSeuilChart.js - Produits sous leur seuil d'alerte (état actuel, indépendant de la période)

import React, { useMemo } from 'react';
import Chart from 'react-apexcharts';
import {
    ChartCard, Vide, hauteurBarres, graduationEntiere, RESPONSIVE_BARRES, unites
} from './chartsCommuns';

// Au-delà, le graphique devient illisible
export const MAX_SOUS_SEUIL = 30;

/**
 * @param {Array}  sousSeuil Produits sous le seuil, les plus critiques d'abord (produitsSousSeuil).
 * @param {Object} couleurs  Couleurs résolues (alerte, seuil, grille).
 */
const SousSeuilChart = ({ sousSeuil, couleurs }) => {
    const affiches = useMemo(() => sousSeuil.slice(0, MAX_SOUS_SEUIL), [sousSeuil]);

    const series = useMemo(() => [{
        name: 'Stock actuel',
        data: affiches.map(p => ({
            x: p.nom_produit,
            y: p.stock_actuel,
            goals: [{ name: "Seuil d'alerte", value: p.seuil_alerte, strokeWidth: 3, strokeColor: couleurs.seuil }],
        })),
    }], [affiches, couleurs]);

    const options = useMemo(() => ({
        chart: { toolbar: { show: false }, fontFamily: 'inherit' },
        plotOptions: { bar: { horizontal: true, barHeight: '60%', borderRadius: 3 } },
        dataLabels: { enabled: false },
        colors: [couleurs.alerte],
        xaxis: { labels: { formatter: graduationEntiere } },
        yaxis: { labels: { maxWidth: 180, style: { fontSize: '11px' } } },
        responsive: RESPONSIVE_BARRES,
        legend: {
            show: true,
            position: 'top',
            showForSingleSeries: true,
            customLegendItems: ['Stock actuel', "Seuil d'alerte"],
            markers: { fillColors: [couleurs.alerte, couleurs.seuil] },
        },
        grid: { borderColor: couleurs.grille },
        tooltip: { y: { formatter: (val) => unites(val) } },
    }), [couleurs]);

    return (
        <ChartCard
            title="Produits sous le seuil d'alerte"
            subtitle={sousSeuil.length > MAX_SOUS_SEUIL
                ? `État actuel - les ${MAX_SOUS_SEUIL} plus critiques sur ${sousSeuil.length}`
                : 'État actuel, quelle que soit la période'}
        >
            {affiches.length > 0 ? (
                <Chart options={options} series={series} type="bar" height={hauteurBarres(affiches.length)} />
            ) : (
                <Vide>Aucun produit n'est sous son seuil d'alerte.</Vide>
            )}
        </ChartCard>
    );
};

export default SousSeuilChart;
