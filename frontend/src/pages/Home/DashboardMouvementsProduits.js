// DashboardMouvementsProduits.js - Accueil : mouvements de stock par produit.
// Classement des produits (entrées, entrées ajustement, sorties) et, pour le
// produit choisi, graphique mensuel en miroir (entrées au-dessus de l'axe,
// sorties en dessous) et liste de ses derniers mouvements.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Chart from 'react-apexcharts';
import { FaExchangeAlt, FaArrowRight } from 'react-icons/fa';
import { fetchStatsMouvementsProduits, fetchHistoriqueProduit, fetchAnneesDisponibles } from '../../services/api';
import { cssVar } from '../../styles/cssVar';
import {
  TYPES_MOUVEMENT, TOUS_ACTIFS, MOIS_COURTS, fmt, classerProduits, filtrerMouvements,
  seriesMensuelles, anneesEntre, volumeActif, uniteProduit, libelleUnite,
} from '../HistoriqueArrivees/mouvementsProduits';
import MouvementsProduitTable from '../HistoriqueArrivees/MouvementsProduitTable';
import './DashboardMouvementsProduits.css';

const ANNEE_COURANTE = new Date().getFullYear();
export const NB_PRODUITS = 10;
export const NB_MOUVEMENTS = 8;
const FONT = "'Inter Variable', system-ui, sans-serif";

// Couleurs sur fond sombre, dans l'ordre de TYPES_MOUVEMENT
const COULEURS = {
  entrees: cssVar('--color-primary-light'),
  ajustements: cssVar('--color-sky-light'),
  sorties: cssVar('--color-rose'),
  corrections: cssVar('--dash-text-sub'),
};

// annee / onAnneeChange (facultatifs) : année choisie par le parent, pour la
// partager avec d'autres tableaux ; sans eux, le tableau garde sa propre année.
const DashboardMouvementsProduits = ({ annee: anneeParent, onAnneeChange } = {}) => {
  const [anneeInterne, setAnneeInterne] = useState(ANNEE_COURANTE);
  const annee = anneeParent ?? anneeInterne;
  const setAnnee = onAnneeChange ?? setAnneeInterne;
  const [annees, setAnnees] = useState([ANNEE_COURANTE]);
  const [stats, setStats] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [actifs, setActifs] = useState(TOUS_ACTIFS);
  const [idChoisi, setIdChoisi] = useState(null);
  const [historique, setHistorique] = useState(null);
  const [erreurHistorique, setErreurHistorique] = useState(null);

  // Années couvertes par les mouvements
  useEffect(() => {
    const controller = new AbortController();
    fetchAnneesDisponibles(controller.signal)
      .then(r => { if (r) setAnnees(anneesEntre(r.minYear, Math.max(r.maxYear, ANNEE_COURANTE))); })
      .catch(() => { /* on garde l'année en cours */ });
    return () => controller.abort();
  }, []);

  // Stats par produit de l'année
  useEffect(() => {
    const controller = new AbortController();
    setErreur(null);
    fetchStatsMouvementsProduits(annee, controller.signal)
      .then(r => { if (r) setStats(r); })
      .catch(e => { setErreur(e.message); setStats(null); });
    return () => controller.abort();
  }, [annee]);

  const classement = useMemo(() => classerProduits(stats?.produits, actifs, NB_PRODUITS), [stats, actifs]);
  const choisi = classement.find(p => p.id_produit === idChoisi) || classement[0] || null;
  const idProduit = choisi?.id_produit ?? null;
  const maxVolume = classement[0]?.volume || 1;

  // Mouvements du produit choisi
  useEffect(() => {
    if (idProduit === null) { setHistorique(null); return undefined; }
    const controller = new AbortController();
    setErreurHistorique(null);
    fetchHistoriqueProduit(idProduit, annee, controller.signal)
      .then(r => { if (r) setHistorique(r); })
      .catch(e => { setErreurHistorique(e.message); setHistorique(null); });
    return () => controller.abort();
  }, [idProduit, annee]);

  // Au moins un type reste affiché
  const basculer = (categorie) => setActifs(prev => {
    const suivant = { ...prev, [categorie]: !prev[categorie] };
    return Object.values(suivant).some(Boolean) ? suivant : prev;
  });

  const unite = uniteProduit(choisi?.nom_produit);
  // « 220 pièces », « −900 m » : unité en petit après la valeur
  const avecUnite = (texte, quantite) => (
    <>{texte}<span className="dmp-kpi-unite">{'\u00a0'}{libelleUnite(unite, quantite)}</span></>
  );

  const series = useMemo(
    () => (choisi ? seriesMensuelles(choisi.mois, actifs, { miroir: true }) : []),
    [choisi, actifs],
  );

  const options = useMemo(() => ({
    chart: { type: 'bar', stacked: true, toolbar: { show: false }, fontFamily: FONT, background: 'transparent', animations: { enabled: false } },
    theme: { mode: 'dark' },
    colors: series.map(s => COULEURS[s.categorie]),
    plotOptions: { bar: { columnWidth: '55%', borderRadius: 3 } },
    dataLabels: { enabled: false },
    legend: { show: false },
    grid: { borderColor: 'rgba(100, 116, 139, 0.2)', strokeDashArray: 3 },
    xaxis: { categories: MOIS_COURTS, labels: { style: { colors: cssVar('--dash-text-sub') } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { formatter: v => fmt(Math.abs(Math.round(v))), style: { colors: cssVar('--dash-text-sub') } } },
    annotations: { yaxis: [{ y: 0, borderColor: cssVar('--dash-text-sub'), strokeDashArray: 0 }] },
    tooltip: { theme: 'dark', shared: true, intersect: false, y: { formatter: v => `${fmt(Math.abs(v))} ${libelleUnite(unite, v)}` } },
  }), [series, unite]);

  // Historique encore celui d'un autre produit / d'une autre année : pas affiché
  const historiqueAJour = historique?.produit?.id_produit === idProduit && historique?.annee === annee;
  const mouvements = useMemo(
    () => filtrerMouvements(historiqueAJour ? historique.mouvements : [], actifs),
    [historiqueAJour, historique, actifs],
  );

  const corps = () => {
    if (erreur) return <div className="dmp-message" role="alert">Erreur : {erreur}</div>;
    if (!stats) return <div className="dmp-message">Chargement des mouvements {annee}…</div>;
    if (!choisi) return <div className="dmp-message">Aucun mouvement de ces types en {annee}.</div>;

    return (
      <div className="dmp-grid">
        <section className="dmp-panel dmp-classement" aria-label="Produits les plus mouvementés">
          <div className="dmp-panel-head">
            <h3 className="dmp-panel-title">Produits les plus mouvementés</h3>
            <span className="dmp-panel-sub">en mètres ou en pièces · {annee}</span>
          </div>
          <ul className="dmp-liste">
            {classement.map(p => {
              const actif = p.id_produit === choisi.id_produit;
              const entrees = (p.totaux.entrees || 0) + (p.totaux.ajustements || 0);
              const corrections = p.totaux.corrections || 0;
              return (
                <li key={p.id_produit}>
                  <button
                    type="button"
                    className={`dmp-produit ${actif ? 'active' : ''}`}
                    aria-pressed={actif}
                    onClick={() => setIdChoisi(p.id_produit)}
                  >
                    <span className="dmp-produit-ligne">
                      <span className="dmp-produit-nom">{p.nom_produit}</span>
                      <span className="dmp-produit-resume">
                        {fmt(entrees)} / −{fmt(p.totaux.sorties)} {libelleUnite(uniteProduit(p.nom_produit))}
                        {corrections > 0 && <span className="dmp-produit-correction" title="Corrections de stock"> · corr. −{fmt(corrections)}</span>}
                      </span>
                    </span>
                    <span className="dmp-barre" aria-hidden="true">
                      {TYPES_MOUVEMENT.filter(t => actifs[t.categorie]).map(t => (
                        <span
                          key={t.categorie}
                          className={`dmp-segment dmp-segment-${t.categorie}`}
                          style={{ width: `${((p.totaux[t.categorie] || 0) / maxVolume) * 100}%` }}
                        />
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="dmp-panel dmp-detail" aria-label={`Détail : ${choisi.nom_produit}`}>
          <div className="dmp-detail-head">
            <div>
              <p className="dmp-panel-sub">Produit sélectionné</p>
              <h3 className="dmp-produit-titre">{choisi.nom_produit}</h3>
            </div>
            <div className="dmp-kpis">
              {TYPES_MOUVEMENT.map(t => (
                <div key={t.categorie} className={`dmp-kpi dmp-kpi-${t.categorie}`}>
                  <span className="dmp-kpi-label">{t.pluriel}</span>
                  <span className="dmp-kpi-valeur">{avecUnite(`${t.sens < 0 ? '−' : ''}${fmt(choisi.totaux[t.categorie])}`, choisi.totaux[t.categorie])}</span>
                </div>
              ))}
              <div className="dmp-kpi" title="Stock actuel moins tous les mouvements depuis le 1er janvier">
                <span className="dmp-kpi-label">Stock au 1er janv.</span>
                <span className="dmp-kpi-valeur">{historiqueAJour && Number.isFinite(historique.stock_debut) ? avecUnite(fmt(historique.stock_debut), historique.stock_debut) : '…'}</span>
              </div>
              <div className="dmp-kpi">
                <span className="dmp-kpi-label">Stock actuel</span>
                <span className="dmp-kpi-valeur">{avecUnite(fmt(choisi.quantite_en_stock), choisi.quantite_en_stock)}</span>
              </div>
            </div>
          </div>

          <div className="dmp-chart">
            <p className="dmp-chart-legende">Entrées au-dessus de l'axe, sorties et corrections de stock en dessous</p>
            {volumeActif(choisi.totaux, actifs) > 0 && (
              <Chart key={`${choisi.id_produit}-${annee}`} options={options} series={series} type="bar" height={260} />
            )}
          </div>

          <div className="dmp-mouvements">
            <div className="dmp-panel-head">
              <h4 className="dmp-panel-title">Derniers mouvements</h4>
              <Link to="/Mouvements" className="dmp-lien">Voir tous les mouvements <FaArrowRight aria-hidden="true" /></Link>
            </div>
            {erreurHistorique ? (
              <div className="dmp-message" role="alert">Erreur : {erreurHistorique}</div>
            ) : (
              <MouvementsProduitTable
                theme="sombre"
                unite={unite}
                mouvements={mouvements.slice(0, NB_MOUVEMENTS)}
                vide={historiqueAJour ? `Aucun mouvement de ces types en ${annee}.` : 'Chargement…'}
              />
            )}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="dmp-root">
      <header className="dmp-header">
        <div className="dmp-header-left">
          <div className="dmp-icon-box" aria-hidden="true"><FaExchangeAlt /></div>
          <div>
            <h2 className="dmp-title">Mouvements par produit</h2>
            <p className="dmp-subtitle">Entrées, entrées ajustement et sorties de chaque produit</p>
          </div>
        </div>
        <div className="dmp-controls">
          <div className="dmp-types" role="group" aria-label="Types de mouvements affichés">
            {TYPES_MOUVEMENT.map(t => (
              <button
                key={t.categorie}
                type="button"
                className={`dmp-type ${actifs[t.categorie] ? 'active' : ''}`}
                aria-pressed={actifs[t.categorie]}
                onClick={() => basculer(t.categorie)}
              >
                <span className={`dmp-dot dmp-dot-${t.categorie}`} aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
          <label className="dmp-annee">
            Année
            <select value={annee} onChange={e => setAnnee(Number(e.target.value))}>
              {annees.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
      </header>
      {corps()}
    </div>
  );
};

export default DashboardMouvementsProduits;
