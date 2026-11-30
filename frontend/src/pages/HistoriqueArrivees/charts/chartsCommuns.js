// chartsCommuns.js - Éléments partagés par les graphiques de l'historique de stock

import React from 'react';
import { Card } from 'react-bootstrap';

export const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
export const unites = (n) => `${fmt(Math.abs(n))} unité(s)`;

export const ChartCard = ({ title, subtitle, actions, children }) => (
    <Card className="border-0 mb-4 hac-chart-card">
        <Card.Body className="p-3 p-md-4">
            <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
                <div>
                    <h6 className="fw-bold text-dark mb-0">{title}</h6>
                    {subtitle && <p className="text-muted small mb-0">{subtitle}</p>}
                </div>
                {actions && <div className="d-flex flex-wrap align-items-center gap-2">{actions}</div>}
            </div>
            {children}
        </Card.Body>
    </Card>
);

export const Vide = ({ children }) => (
    <div className="text-center py-5">
        <p className="text-muted small mb-0">{children}</p>
    </div>
);

// Hauteur d'un graphique en barres horizontales selon le nombre de lignes
export const hauteurBarres = (n) => Math.max(180, n * 28 + 90);

// Graduations entières seulement : les quantités sont des unités
export const graduationEntiere = (val) => (Number.isInteger(Number(val)) ? fmt(Math.abs(Number(val))) : '');

// Barres horizontales sur mobile : noms de produits plus courts, moins de graduations
export const RESPONSIVE_BARRES = [{
    breakpoint: 576,
    options: {
        xaxis: { tickAmount: 4 },
        yaxis: { labels: { maxWidth: 100, style: { fontSize: '10px' } } },
    },
}];
