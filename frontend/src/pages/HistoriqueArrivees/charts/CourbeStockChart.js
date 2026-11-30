// CourbeStockChart.js - Évolution du stock d'un produit sur la période

import React, { useMemo } from 'react';
import { Form } from 'react-bootstrap';
import Chart from 'react-apexcharts';
import dayjs from 'dayjs';
import { ChartCard, Vide, fmt, unites } from './chartsCommuns';

/**
 * @param {Array}       produits          Produits proposés dans la liste (triés par nom).
 * @param {number|null} idProduit         Produit affiché.
 * @param {Function}    onProduitChange
 * @param {Array}       points            Points { x, y } (courbeStock).
 * @param {number|null} seuil             Seuil d'alerte du produit (ligne horizontale).
 * @param {Object}      couleurs          Couleurs résolues (stock, seuil, grille).
 */
const CourbeStockChart = ({ produits, idProduit, onProduitChange, points, seuil, couleurs }) => {
    const series = useMemo(() => [{ name: 'Stock', data: points }], [points]);

    const options = useMemo(() => ({
        chart: { toolbar: { show: false }, zoom: { enabled: false }, fontFamily: 'inherit' },
        stroke: { curve: 'stepline', width: 2 },
        markers: { size: 3 },
        dataLabels: { enabled: false },
        colors: [couleurs.stock],
        xaxis: { type: 'datetime', labels: { datetimeUTC: false } },
        yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (val) => fmt(Math.round(val)) } },
        grid: { borderColor: couleurs.grille },
        tooltip: {
            x: { formatter: (val) => dayjs(val).format('DD/MM/YYYY HH:mm') },
            y: { formatter: (val) => unites(val) },
        },
        annotations: {
            yaxis: seuil !== null && seuil !== undefined ? [{
                y: seuil,
                borderColor: couleurs.seuil,
                strokeDashArray: 4,
                // Étiquette à gauche (ancrée à droite, elle sort du graphique) et sans
                // fond : ApexCharts mesure le fond avant le chargement de la police,
                // ce qui coupait la fin du texte.
                label: {
                    position: 'left',
                    textAnchor: 'start',
                    offsetX: 4,
                    borderWidth: 0,
                    text: `Seuil d'alerte : ${fmt(seuil)}`,
                    style: { background: 'transparent', color: couleurs.seuil, fontSize: '11px', fontWeight: 600 },
                },
            }] : [],
        },
    }), [seuil, couleurs]);

    return (
        <ChartCard
            title="Évolution du stock"
            subtitle="Stock après chaque mouvement, sur la période"
            actions={produits.length > 0 && (
                <Form.Select
                    size="sm"
                    className="w-auto hac-chart-select hac-chart-select--produit"
                    aria-label="Produit affiché dans la courbe de stock"
                    value={idProduit ?? ''}
                    onChange={(e) => onProduitChange(Number(e.target.value))}
                >
                    {produits.map(p => (
                        <option key={p.id_produit} value={p.id_produit}>{p.nom_produit}</option>
                    ))}
                </Form.Select>
            )}
        >
            {points.length > 0 ? (
                <div className="hac-chart-area">
                    <Chart options={options} series={series} type="line" height="100%" />
                </div>
            ) : (
                <Vide>Aucun mouvement pour cette période.</Vide>
            )}
        </ChartCard>
    );
};

export default CourbeStockChart;
