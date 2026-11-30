// ActiviteChart.js - Entrées (vers le haut) et sorties (vers le bas) dans le temps, sur la période
//
// Complète DashboardHistoriqueChart (accueil, par mois sur une année) : ici le
// découpage suit la période choisie (jour, semaine ou mois).

import React, { useMemo } from 'react';
import Chart from 'react-apexcharts';
import dayjs from 'dayjs';
import { ChartCard, Vide, graduationEntiere, unites } from './chartsCommuns';

const LIBELLES = {
    day: { sousTitre: 'par jour', axe: 'DD/MM', infobulle: (d) => d.format('DD/MM/YYYY') },
    week: { sousTitre: 'par semaine', axe: 'DD/MM', infobulle: (d) => `Semaine du ${d.format('DD/MM/YYYY')}` },
    month: { sousTitre: 'par mois', axe: 'MM/YYYY', infobulle: (d) => d.format('MM/YYYY') },
};

/**
 * @param {string} unite    'day' | 'week' | 'month' (activiteParIntervalle).
 * @param {Array}  points   { x, entrees, sorties } par intervalle.
 * @param {Object} couleurs Couleurs résolues (entree, sortie, grille).
 */
const ActiviteChart = ({ unite, points, couleurs }) => {
    const libelles = LIBELLES[unite] ?? LIBELLES.day;
    const aDesMouvements = points.some(p => p.entrees || p.sorties);

    const series = useMemo(() => [
        { name: 'Entrées', data: points.map(p => p.entrees) },
        { name: 'Sorties', data: points.map(p => -p.sorties) },
    ], [points]);

    const options = useMemo(() => ({
        chart: { stacked: true, toolbar: { show: false }, zoom: { enabled: false }, fontFamily: 'inherit' },
        plotOptions: { bar: { columnWidth: '70%', borderRadius: 2 } },
        dataLabels: { enabled: false },
        colors: [couleurs.entree, couleurs.sortie],
        xaxis: {
            categories: points.map(p => dayjs(p.x).format(libelles.axe)),
            labels: { rotate: -45, hideOverlappingLabels: true, style: { fontSize: '11px' } },
            tickPlacement: 'on',
        },
        yaxis: { labels: { formatter: graduationEntiere } },
        legend: { position: 'top', markers: { shape: 'circle' } },
        grid: { borderColor: couleurs.grille },
        tooltip: {
            shared: true,
            intersect: false,
            x: { formatter: (_val, { dataPointIndex }) => libelles.infobulle(dayjs(points[dataPointIndex]?.x)) },
            y: { formatter: (val) => unites(val) },
        },
    }), [points, libelles, couleurs]);

    return (
        <ChartCard title="Activité sur la période" subtitle={`Entrées et sorties ${libelles.sousTitre}`}>
            {aDesMouvements ? (
                <div className="hac-chart-area hac-chart-area--activite">
                    <Chart options={options} series={series} type="bar" height="100%" />
                </div>
            ) : (
                <Vide>Aucun mouvement pour cette période.</Vide>
            )}
        </ChartCard>
    );
};

export default ActiviteChart;
