// ClassementChart.js - Top des produits : entrées (à droite) / sorties (à gauche)

import React, { useMemo } from 'react';
import { Badge, Form } from 'react-bootstrap';
import Chart from 'react-apexcharts';
import {
    ChartCard, Vide, hauteurBarres, graduationEntiere, RESPONSIVE_BARRES, unites
} from './chartsCommuns';

// Nombre de produits affichés dans le classement
export const TOP_N_OPTIONS = [10, 20, 50, 100];

/**
 * @param {Array}    classement  Agrégats par produit, déjà triés et limités (topProduits).
 * @param {number}   topN        Nombre de produits demandé.
 * @param {Function} onTopNChange
 * @param {Object}   couleurs    Couleurs résolues (entree, sortie, grille).
 */
const ClassementChart = ({ classement, topN, onTopNChange, couleurs }) => {
    const series = useMemo(() => [
        { name: 'Entrées', data: classement.map(p => p.entrees) },
        { name: 'Sorties', data: classement.map(p => -p.sorties) },
    ], [classement]);

    const options = useMemo(() => ({
        chart: { stacked: true, toolbar: { show: false }, fontFamily: 'inherit' },
        plotOptions: { bar: { horizontal: true, barHeight: '70%', borderRadius: 3 } },
        dataLabels: { enabled: false },
        colors: [couleurs.entree, couleurs.sortie],
        xaxis: {
            categories: classement.map(p => p.nom_produit),
            labels: { formatter: graduationEntiere },
        },
        yaxis: { labels: { maxWidth: 180, style: { fontSize: '11px' } } },
        responsive: RESPONSIVE_BARRES,
        legend: { position: 'top', markers: { shape: 'circle' } },
        grid: { borderColor: couleurs.grille, xaxis: { lines: { show: true } }, yaxis: { lines: { show: false } } },
        tooltip: {
            shared: true,
            intersect: false,
            y: { formatter: (val) => unites(val) },
        },
    }), [classement, couleurs]);

    return (
        <ChartCard
            title="Top des produits par entrées"
            subtitle="Entrées et sorties sur la période"
            actions={(
                <>
                    <Form.Select
                        size="sm"
                        className="w-auto hac-chart-select"
                        aria-label="Nombre de produits affichés"
                        value={topN}
                        onChange={(e) => onTopNChange(Number(e.target.value))}
                    >
                        {TOP_N_OPTIONS.map(n => <option key={n} value={n}>Top {n}</option>)}
                    </Form.Select>
                    <Badge bg="light" text="dark" className="px-3 py-2 rounded-pill hac-chart-count">
                        {classement.length} produit(s) affiché(s)
                    </Badge>
                </>
            )}
        >
            {classement.length > 0 ? (
                <Chart options={options} series={series} type="bar" height={hauteurBarres(classement.length)} />
            ) : (
                <Vide>Aucune donnée pour cette période.</Vide>
            )}
        </ChartCard>
    );
};

export default ClassementChart;
