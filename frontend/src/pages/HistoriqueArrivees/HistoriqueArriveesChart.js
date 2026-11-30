// HistoriqueArriveesChart.js - Analyse de l'historique de stock (historique_arrive)
//
// Chaque ligne d'historique porte une variation SIGNÉE (quantite_arrivee) :
// positive pour une entrée, négative pour une sortie ou une annulation
// (voir backend-Prisma/services/stockService.js). Les entrées et les sorties
// sont donc toujours séparées avant d'être additionnées.

import React, { useState, useEffect, useMemo } from 'react';
import {
    Container, Card, Spinner, Alert, Badge, Row, Col,
    ButtonGroup, Button, Form
} from 'react-bootstrap';
import Chart from 'react-apexcharts';
import { Link } from 'react-router-dom';
import { cssVar } from '../../styles/cssVar';
import {
    FaArrowDown, FaArrowRight, FaArrowUp, FaCubes, FaExclamationTriangle
} from 'react-icons/fa';
import { getHistoriqueArrivees } from '../../services/api';
import dayjs from 'dayjs';
import './HistoriqueArriveesChart.css';

// ─── Constantes ───────────────────────────────────────────────────────────────

export const PERIODS = [
    { label: '7 jours', value: 7 },
    { label: '30 jours', value: 30 },
    { label: '90 jours', value: 90 },
    { label: 'Tout', value: 0 },
];

// Nombre de produits affichés dans le classement
const TOP_N_OPTIONS = [10, 20, 50, 100];

// Au-delà, le graphique des produits sous le seuil devient illisible
const MAX_SOUS_SEUIL = 30;

const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
const unites = (n) => `${fmt(Math.abs(n))} unité(s)`;

// ─── Calculs (fonctions pures, testées dans HistoriqueArriveesChart.test.js) ─

/** Règle « stock bas » identique au backend (constants/seuilsAlerte.js) : seuil null = pas d'alerte. */
export const estSousSeuil = (stock, seuil) =>
    seuil !== null && seuil !== undefined && (stock ?? 0) <= seuil;

/** Lignes de l'API → format interne. Les lignes sans produit sont ignorées. */
export const normaliserLignes = (lignes) =>
    (Array.isArray(lignes) ? lignes : [])
        .filter(item => item && item.id_produit !== null && item.id_produit !== undefined)
        .map(item => {
            const nom = item.nom_produit ?? item.produit?.nom_produit;
            return {
                id_arrivage: item.id_arrivage,
                id_produit: item.id_produit,
                nom_produit: nom && nom !== 'Produit inconnu' ? nom : `Produit #${item.id_produit}`,
                quantite_arrivee: Number(item.quantite_arrivee) || 0,
                quantite_en_stock: item.quantite_en_stock ?? item.produit?.quantite_en_stock ?? 0,
                ancienne_quantite_stock: item.ancienne_quantite_stock ?? null,
                seuil_alerte: item.seuil_alerte ?? item.produit?.seuil_alerte ?? null,
                date_arrivee: item.date_arrivee,
            };
        });

/** Garde les lignes des `jours` derniers jours (0 = tout l'historique). */
export const filtrerParPeriode = (lignes, jours, maintenant = dayjs()) => {
    if (!jours) return lignes;
    const debut = dayjs(maintenant).subtract(jours, 'day').startOf('day').valueOf();
    return lignes.filter(item => dayjs(item.date_arrivee).valueOf() >= debut);
};

/**
 * Agrège les lignes par produit (clé : id_produit, pas le nom, qui peut changer
 * ou être partagé). Indépendant de l'ordre des lignes reçues.
 */
export const agregerParProduit = (lignes) => {
    const parProduit = new Map();
    lignes.forEach(item => {
        let produit = parProduit.get(item.id_produit);
        if (!produit) {
            produit = {
                id_produit: item.id_produit,
                nom_produit: item.nom_produit,
                entrees: 0,
                sorties: 0,          // valeur positive
                nombre_mouvements: 0,
                dernier_mouvement: null,
                stock_actuel: item.quantite_en_stock,
                seuil_alerte: item.seuil_alerte,
            };
            parProduit.set(item.id_produit, produit);
        }
        const q = item.quantite_arrivee;
        if (q > 0) produit.entrees += q;
        else produit.sorties += -q;
        produit.nombre_mouvements += 1;
        if (!produit.dernier_mouvement || dayjs(item.date_arrivee).isAfter(produit.dernier_mouvement)) {
            produit.dernier_mouvement = item.date_arrivee;
        }
    });
    return Array.from(parProduit.values());
};

/** Classement par entrées décroissantes (puis sorties), sans modifier le tableau reçu. */
export const topProduits = (agregats, n) =>
    [...agregats]
        .sort((a, b) => (b.entrees - a.entrees) || (b.sorties - a.sorties) || a.nom_produit.localeCompare(b.nom_produit))
        .slice(0, n);

/** Indicateurs de la période. `tousLesProduits` sert au compteur « sous le seuil » (état actuel). */
export const calculerKpis = (lignes, tousLesProduits) => {
    let entrees = 0;
    let sorties = 0;
    let dernier = null;
    lignes.forEach(item => {
        if (item.quantite_arrivee > 0) entrees += item.quantite_arrivee;
        else sorties += -item.quantite_arrivee;
        if (!dernier || dayjs(item.date_arrivee).isAfter(dernier)) dernier = item.date_arrivee;
    });
    return {
        entrees,
        sorties,
        produitsActifs: new Set(lignes.map(item => item.id_produit)).size,
        sousSeuil: tousLesProduits.filter(p => estSousSeuil(p.stock_actuel, p.seuil_alerte)).length,
        dernierMouvement: dernier,
    };
};

/**
 * Courbe du stock d'un produit : stock après chaque mouvement
 * (ancienne_quantite_stock + variation), dans l'ordre chronologique.
 * Un dernier point « aujourd'hui » prolonge la courbe jusqu'au stock actuel.
 */
export const courbeStock = (lignes, idProduit, maintenant = dayjs()) => {
    const mouvements = lignes
        .filter(item => item.id_produit === idProduit)
        .sort((a, b) => (dayjs(a.date_arrivee).valueOf() - dayjs(b.date_arrivee).valueOf())
            || ((a.id_arrivage ?? 0) - (b.id_arrivage ?? 0)));
    if (!mouvements.length) return [];

    let stock = null;
    const points = mouvements.map(item => {
        const avant = item.ancienne_quantite_stock ?? stock ?? 0;
        stock = avant + item.quantite_arrivee;
        return { x: dayjs(item.date_arrivee).valueOf(), y: stock };
    });

    const fin = dayjs(maintenant).valueOf();
    if (fin > points[points.length - 1].x) {
        points.push({ x: fin, y: mouvements[mouvements.length - 1].quantite_en_stock });
    }
    return points;
};

/** Produits actuellement sous leur seuil, les plus critiques (stock / seuil le plus bas) d'abord. */
export const produitsSousSeuil = (agregats) =>
    agregats
        .filter(p => estSousSeuil(p.stock_actuel, p.seuil_alerte))
        .sort((a, b) => {
            const ratio = (p) => (p.seuil_alerte > 0 ? p.stock_actuel / p.seuil_alerte : 0);
            return (ratio(a) - ratio(b)) || a.nom_produit.localeCompare(b.nom_produit);
        });

// ─── Composants ───────────────────────────────────────────────────────────────

// --- Carte KPI (variant : primary | danger | success | warning) ---
const KpiCard = ({ icon: Icon, label, value, variant }) => (
    <Card className={`border-0 h-100 hac-kpi hac-kpi--${variant}`}>
        <Card.Body className="d-flex align-items-center gap-3 p-3">
            <div className="hac-kpi__icon" aria-hidden="true">
                <Icon />
            </div>
            <div>
                <div className="hac-kpi__value">{value}</div>
                <div className="hac-kpi__label">{label}</div>
            </div>
        </Card.Body>
    </Card>
);

const ChartCard = ({ title, subtitle, actions, children }) => (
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

const Vide = ({ children }) => (
    <div className="text-center py-5">
        <p className="text-muted small mb-0">{children}</p>
    </div>
);

// Hauteur d'un graphique en barres horizontales selon le nombre de lignes
const hauteurBarres = (n) => Math.max(180, n * 28 + 90);

// Graduations entières seulement : les quantités sont des unités
const graduationEntiere = (val) => (Number.isInteger(Number(val)) ? fmt(Math.abs(Number(val))) : '');

// Barres horizontales sur mobile : noms de produits plus courts, moins de graduations
const RESPONSIVE_BARRES = [{
    breakpoint: 576,
    options: {
        xaxis: { tickAmount: 4 },
        yaxis: { labels: { maxWidth: 100, style: { fontSize: '10px' } } },
    },
}];

/**
 * @param {Array}   [data]    Historique déjà chargé par la page parente (évite un second appel API).
 *                            Sans ce prop (accueil), le composant charge lui-même les données.
 * @param {boolean} [loading] État de chargement de la page parente, quand `data` est fourni.
 * @param {boolean} [compact] Version accueil : KPI et produits sous le seuil seulement,
 *                            avec un lien vers la page complète.
 */
const HistoriqueArriveesChart = ({ data, loading: loadingParent = false, compact = false }) => {
    const fourniParParent = Array.isArray(data);
    const [donneesChargees, setDonneesChargees] = useState([]);
    const [loadingLocal, setLoadingLocal] = useState(!fourniParParent);
    const [error, setError] = useState(null);
    const [period, setPeriod] = useState(30);
    const [topN, setTopN] = useState(20);
    const [produitCourbe, setProduitCourbe] = useState(null);

    useEffect(() => {
        if (fourniParParent) return undefined;
        let annule = false;
        (async () => {
            setLoadingLocal(true);
            setError(null);
            try {
                const result = await getHistoriqueArrivees();
                if (!annule) setDonneesChargees(result);
            } catch (err) {
                console.error('Erreur chargement:', err);
                if (!annule) setError(`Impossible de charger les données : ${err.message}`);
            } finally {
                if (!annule) setLoadingLocal(false);
            }
        })();
        return () => { annule = true; };
    }, [fourniParParent]);

    const loading = fourniParParent ? loadingParent : loadingLocal;
    const lignes = useMemo(
        () => normaliserLignes(fourniParParent ? data : donneesChargees),
        [fourniParParent, data, donneesChargees]
    );

    // Tous les produits ayant un historique : état actuel du stock (indépendant de la période)
    const tousLesProduits = useMemo(() => agregerParProduit(lignes), [lignes]);

    const lignesPeriode = useMemo(() => filtrerParPeriode(lignes, period), [lignes, period]);
    const agregatsPeriode = useMemo(() => agregerParProduit(lignesPeriode), [lignesPeriode]);
    const classement = useMemo(() => topProduits(agregatsPeriode, topN), [agregatsPeriode, topN]);
    const kpis = useMemo(() => calculerKpis(lignesPeriode, tousLesProduits), [lignesPeriode, tousLesProduits]);
    const sousSeuil = useMemo(() => produitsSousSeuil(tousLesProduits), [tousLesProduits]);

    // Produit de la courbe : choix de l'utilisateur, sinon le premier du classement
    const produitsCourbe = useMemo(
        () => [...agregatsPeriode].sort((a, b) => a.nom_produit.localeCompare(b.nom_produit)),
        [agregatsPeriode]
    );
    const idCourbe = agregatsPeriode.some(p => p.id_produit === produitCourbe)
        ? produitCourbe
        : classement[0]?.id_produit ?? null;
    const pointsCourbe = useMemo(
        () => (idCourbe === null ? [] : courbeStock(lignesPeriode, idCourbe)),
        [lignesPeriode, idCourbe]
    );
    const produitSelectionne = agregatsPeriode.find(p => p.id_produit === idCourbe);

    // ApexCharts a besoin de vraies couleurs : on lit les tokens de styles/theme.css
    const couleurs = useMemo(() => ({
        entree: cssVar('--color-primary'),
        sortie: cssVar('--color-rose'),
        stock: cssVar('--color-success'),
        seuil: cssVar('--color-danger'),
        alerte: cssVar('--color-warning'),
        grille: cssVar('--color-border'),
    }), []);

    // --- Classement : entrées (à droite) / sorties (à gauche) ---
    const classementSeries = useMemo(() => [
        { name: 'Entrées', data: classement.map(p => p.entrees) },
        { name: 'Sorties', data: classement.map(p => -p.sorties) },
    ], [classement]);

    const classementOptions = useMemo(() => ({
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

    // --- Évolution du stock d'un produit ---
    const courbeSeries = useMemo(
        () => [{ name: 'Stock', data: pointsCourbe }],
        [pointsCourbe]
    );
    const courbeOptions = useMemo(() => {
        const seuil = produitSelectionne?.seuil_alerte;
        return {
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
        };
    }, [produitSelectionne, couleurs]);

    // --- Produits sous le seuil (état actuel) ---
    const sousSeuilAffiches = useMemo(() => sousSeuil.slice(0, MAX_SOUS_SEUIL), [sousSeuil]);
    const seuilSeries = useMemo(() => [{
        name: 'Stock actuel',
        data: sousSeuilAffiches.map(p => ({
            x: p.nom_produit,
            y: p.stock_actuel,
            goals: [{ name: "Seuil d'alerte", value: p.seuil_alerte, strokeWidth: 3, strokeColor: couleurs.seuil }],
        })),
    }], [sousSeuilAffiches, couleurs]);
    const seuilOptions = useMemo(() => ({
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

    if (loading) {
        return (
            <Container className="d-flex justify-content-center align-items-center hac-chart-loading">
                <div className="text-center">
                    <Spinner animation="grow" variant="primary" />
                    <p className="text-muted mt-3 small">Chargement des données...</p>
                </div>
            </Container>
        );
    }

    if (error) {
        return (
            <Container className="p-4">
                <Alert variant="danger" className="rounded-3 border-0 shadow-sm">
                    <Alert.Heading className="fs-6 fw-bold">⚠️ Erreur de chargement</Alert.Heading>
                    <p className="mb-0 small">{error}</p>
                </Alert>
            </Container>
        );
    }

    return (
        <Container fluid className="p-0">
            {/* En-tête */}
            <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
                <div>
                    <h5 className="fw-bold text-dark mb-1 hac-chart-title">
                        Analyse des entrées et sorties de stock
                    </h5>
                    <p className="text-muted small mb-0">
                        {agregatsPeriode.length} produit(s) - {lignesPeriode.length} mouvement(s)
                        {kpis.dernierMouvement && ` - dernier le ${dayjs(kpis.dernierMouvement).format('DD/MM/YYYY')}`}
                    </p>
                </div>
                <ButtonGroup size="sm" className="hac-period-group" aria-label="Période">
                    {PERIODS.map(p => (
                        <Button
                            key={p.value}
                            variant={period === p.value ? 'primary' : 'outline-secondary'}
                            onClick={() => setPeriod(p.value)}
                            className={`hac-period-btn ${period === p.value ? 'is-active' : ''}`}
                            aria-pressed={period === p.value}
                        >
                            {p.label}
                        </Button>
                    ))}
                </ButtonGroup>
            </div>

            {/* KPI */}
            <Row className="g-3 mb-4">
                <Col xs={6} md={3}>
                    <KpiCard icon={FaArrowDown} label="Entrées" value={fmt(kpis.entrees)} variant="primary" />
                </Col>
                <Col xs={6} md={3}>
                    <KpiCard icon={FaArrowUp} label="Sorties" value={fmt(kpis.sorties)} variant="danger" />
                </Col>
                <Col xs={6} md={3}>
                    <KpiCard icon={FaCubes} label="Produits actifs" value={fmt(kpis.produitsActifs)} variant="success" />
                </Col>
                <Col xs={6} md={3}>
                    <KpiCard
                        icon={FaExclamationTriangle}
                        label="Sous le seuil"
                        value={fmt(kpis.sousSeuil)}
                        variant="warning"
                    />
                </Col>
            </Row>

            {/* Classement et courbe : page Historique seulement */}
            {!compact && (<>
            {/* Classement entrées / sorties */}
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
                            onChange={(e) => setTopN(Number(e.target.value))}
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
                    <Chart
                        options={classementOptions}
                        series={classementSeries}
                        type="bar"
                        height={hauteurBarres(classement.length)}
                    />
                ) : (
                    <Vide>Aucune donnée pour cette période.</Vide>
                )}
            </ChartCard>

            {/* Évolution du stock d'un produit */}
            <ChartCard
                title="Évolution du stock"
                subtitle="Stock après chaque mouvement, sur la période"
                actions={produitsCourbe.length > 0 && (
                    <Form.Select
                        size="sm"
                        className="w-auto hac-chart-select hac-chart-select--produit"
                        aria-label="Produit affiché dans la courbe de stock"
                        value={idCourbe ?? ''}
                        onChange={(e) => setProduitCourbe(Number(e.target.value))}
                    >
                        {produitsCourbe.map(p => (
                            <option key={p.id_produit} value={p.id_produit}>{p.nom_produit}</option>
                        ))}
                    </Form.Select>
                )}
            >
                {pointsCourbe.length > 0 ? (
                    <div className="hac-chart-area">
                        <Chart options={courbeOptions} series={courbeSeries} type="line" height="100%" />
                    </div>
                ) : (
                    <Vide>Aucun mouvement pour cette période.</Vide>
                )}
            </ChartCard>
            </>)}

            {/* Produits sous le seuil (état actuel, indépendant de la période) */}
            <ChartCard
                title="Produits sous le seuil d'alerte"
                subtitle={sousSeuil.length > MAX_SOUS_SEUIL
                    ? `État actuel - les ${MAX_SOUS_SEUIL} plus critiques sur ${sousSeuil.length}`
                    : 'État actuel, quelle que soit la période'}
            >
                {sousSeuilAffiches.length > 0 ? (
                    <Chart
                        options={seuilOptions}
                        series={seuilSeries}
                        type="bar"
                        height={hauteurBarres(sousSeuilAffiches.length)}
                    />
                ) : (
                    <Vide>Aucun produit n'est sous son seuil d'alerte.</Vide>
                )}
            </ChartCard>

            {/* Sans droit de lecture des stocks, l'API renvoie une liste vide : pas de lien */}
            {compact && lignes.length > 0 && (
                <div className="text-end">
                    <Link to="/HistoriqueArrivees" className="hac-detail-link">
                        Classement et évolution du stock <FaArrowRight aria-hidden="true" />
                    </Link>
                </div>
            )}
        </Container>
    );
};

export default HistoriqueArriveesChart;
