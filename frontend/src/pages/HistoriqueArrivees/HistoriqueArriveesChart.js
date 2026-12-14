// HistoriqueArriveesChart.js - Analyse de l'historique de stock (historique_arrive)
//
// Ce composant charge et prépare les données, gère les filtres et la mise en page.
// Les calculs sont dans historiqueCalculs.js, chaque graphique dans charts/.

import React, { useState, useEffect, useMemo } from 'react';
import {
    Container, Card, Spinner, Alert, Row, Col, ButtonGroup, Button
} from 'react-bootstrap';
import { Link } from 'react-router-dom';
import { cssVar } from '../../styles/cssVar';
import {
    FaArrowDown, FaArrowRight, FaArrowUp, FaCubes, FaExclamationTriangle
} from 'react-icons/fa';
import { getHistoriqueArrivees, fetchProduits } from '../../services/api';
import dayjs from 'dayjs';
import {
    normaliserLignes, normaliserProduits, filtrerParPeriode, agregerParProduit, topProduits,
    calculerKpis, courbeStock, produitsSousSeuil, activiteParIntervalle, calculerCouverture,
} from './historiqueCalculs';
import { fmt } from './charts/chartsCommuns';
import ActiviteChart from './charts/ActiviteChart';
import CouvertureChart from './charts/CouvertureChart';
import ClassementChart from './charts/ClassementChart';
import CourbeStockChart from './charts/CourbeStockChart';
import SousSeuilChart from './charts/SousSeuilChart';
import './HistoriqueArriveesChart.css';

export const PERIODS = [
    { label: '7 jours', value: 7 },
    { label: '30 jours', value: 30 },
    { label: '90 jours', value: 90 },
    { label: 'Tout', value: 0 },
];

// Produits affichés dans « Stock restant en jours » (accueil / page complète)
const MAX_COUVERTURE = { compact: 10, complet: 20 };

const libellePeriode = (jours) => (jours ? `des ${jours} derniers jours` : 'depuis le premier mouvement');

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
    // Liste des produits (état actuel), pour les seuils. null = pas (encore) disponible.
    const [produitsCharges, setProduitsCharges] = useState(null);

    // Chargé dans les deux modes : la page parente ne fournit que l'historique.
    // En cas d'échec (pas de droit stock, réseau), on se rabat sur les produits de l'historique.
    useEffect(() => {
        let annule = false;
        fetchProduits()
            .then(result => { if (!annule) setProduitsCharges(normaliserProduits(result)); })
            .catch(() => {});
        return () => { annule = true; };
    }, []);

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

    // Produits ayant un historique, avec leur état actuel (indépendant de la période)
    const produitsHistorique = useMemo(() => agregerParProduit(lignes), [lignes]);
    // Seuils : tous les produits du stock, y compris ceux sans historique (ex. jamais réapprovisionnés)
    const tousLesProduits = produitsCharges ?? produitsHistorique;

    const lignesPeriode = useMemo(() => filtrerParPeriode(lignes, period), [lignes, period]);
    const agregatsPeriode = useMemo(() => agregerParProduit(lignesPeriode), [lignesPeriode]);
    const classement = useMemo(() => topProduits(agregatsPeriode, topN), [agregatsPeriode, topN]);
    const kpis = useMemo(() => calculerKpis(lignesPeriode, tousLesProduits), [lignesPeriode, tousLesProduits]);
    const sousSeuil = useMemo(() => produitsSousSeuil(tousLesProduits), [tousLesProduits]);
    const activite = useMemo(
        () => (compact ? null : activiteParIntervalle(lignesPeriode, period)),
        [compact, lignesPeriode, period]
    );
    const couverture = useMemo(() => calculerCouverture(lignesPeriode, period), [lignesPeriode, period]);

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

            {/* Activité, classement et courbe : page Historique seulement */}
            {!compact && (<>
                <ActiviteChart unite={activite.unite} points={activite.points} couleurs={couleurs} />
                <ClassementChart
                    classement={classement}
                    topN={topN}
                    onTopNChange={setTopN}
                    couleurs={couleurs}
                />
                <CourbeStockChart
                    produits={produitsCourbe}
                    idProduit={idCourbe}
                    onProduitChange={setProduitCourbe}
                    points={pointsCourbe}
                    seuil={produitSelectionne?.seuil_alerte}
                    couleurs={couleurs}
                />
            </>)}

            {/* Ruptures à venir, puis ruptures déjà là : page Historique et accueil */}
            <CouvertureChart
                produits={couverture.produits}
                sansSortie={couverture.sansSortie}
                periode={libellePeriode(period)}
                max={compact ? MAX_COUVERTURE.compact : MAX_COUVERTURE.complet}
                couleurs={couleurs}
            />
            <SousSeuilChart sousSeuil={sousSeuil} couleurs={couleurs} />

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
