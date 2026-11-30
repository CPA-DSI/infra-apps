// CouvertureChart.js - Stock restant en jours, au rythme des sorties de la période
//
// Complète SousSeuilChart : les produits sous le seuil sont déjà en alerte,
// celui-ci montre ceux qui vont y arriver bientôt.

import React, { useMemo } from 'react';
import Chart from 'react-apexcharts';
import {
    ChartCard, Vide, hauteurBarres, RESPONSIVE_BARRES, fmt
} from './chartsCommuns';
import { SEUIL_COUVERTURE_JOURS } from '../historiqueCalculs';

const nombreJours = (n) => `${Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jour(s)`;

/**
 * @param {Array}  produits   Produits triés du plus urgent au moins urgent (calculerCouverture).
 * @param {number} sansSortie Nombre de produits sans sortie sur la période (non affichés).
 * @param {string} periode    Libellé de la période (« des 30 derniers jours »…).
 * @param {number} max        Nombre maximum de produits affichés.
 * @param {Object} couleurs   Couleurs résolues (seuil, alerte, stock, grille).
 */
const CouvertureChart = ({ produits, sansSortie, periode, max, couleurs }) => {
    const affiches = useMemo(() => produits.slice(0, max), [produits, max]);

    const series = useMemo(() => [{
        name: 'Stock restant',
        data: affiches.map(p => ({
            x: p.nom_produit,
            y: p.jours_restants,
            fillColor: p.jours_restants < SEUIL_COUVERTURE_JOURS ? couleurs.seuil : couleurs.alerte,
        })),
    }], [affiches, couleurs]);

    const options = useMemo(() => ({
        chart: { toolbar: { show: false }, fontFamily: 'inherit' },
        plotOptions: { bar: { horizontal: true, barHeight: '60%', borderRadius: 3 } },
        dataLabels: { enabled: false },
        colors: [couleurs.alerte],
        xaxis: { labels: { formatter: (val) => (Number.isInteger(Number(val)) ? fmt(val) : '') } },
        yaxis: { labels: { maxWidth: 180, style: { fontSize: '11px' } } },
        responsive: RESPONSIVE_BARRES,
        legend: {
            show: true,
            position: 'top',
            showForSingleSeries: true,
            customLegendItems: [`Moins de ${SEUIL_COUVERTURE_JOURS} jours`, `${SEUIL_COUVERTURE_JOURS} jours ou plus`],
            markers: { fillColors: [couleurs.seuil, couleurs.alerte] },
        },
        grid: { borderColor: couleurs.grille },
        annotations: {
            xaxis: [{
                x: SEUIL_COUVERTURE_JOURS,
                borderColor: couleurs.seuil,
                strokeDashArray: 4,
            }],
        },
        tooltip: {
            y: {
                formatter: (val, { dataPointIndex }) => {
                    const p = affiches[dataPointIndex];
                    if (!p) return nombreJours(val);
                    const rythme = p.sorties_par_jour.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
                    return `${nombreJours(val)} (stock ${fmt(p.stock_actuel)}, ≈ ${rythme} sortie(s) / jour)`;
                },
            },
        },
    }), [affiches, couleurs]);

    const details = [
        produits.length > max && `les ${max} plus urgents sur ${produits.length}`,
        sansSortie > 0 && `${sansSortie} produit(s) sans sortie non affiché(s)`,
    ].filter(Boolean).join(' - ');

    return (
        <ChartCard
            title="Stock restant en jours"
            subtitle={`Au rythme des sorties ${periode}${details ? ` - ${details}` : ''}`}
        >
            {affiches.length > 0 ? (
                <Chart options={options} series={series} type="bar" height={hauteurBarres(affiches.length)} />
            ) : (
                <Vide>Aucune sortie sur cette période : rien à estimer.</Vide>
            )}
        </ChartCard>
    );
};

export default CouvertureChart;
