// HistoriqueProduitModal.js - Historique d'un produit sur une année :
// entrées, entrées ajustement et sorties mois par mois (barres groupées),
// onglets par type et liste des mouvements avec le stock après chacun.
import React, { useEffect, useMemo, useState } from 'react';
import Chart from 'react-apexcharts';
import { FaHistory } from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import { fetchHistoriqueProduit, fetchAnneesDisponibles } from '../../services/api';
import { cssVar } from '../../styles/cssVar';
import {
  TYPES_MOUVEMENT, TOUS_ACTIFS, AUCUN_ACTIF, MOIS_COURTS, fmt, filtrerMouvements, compterParCategorie,
  seriesMensuelles, anneesEntre, uniteProduit, libelleUnite,
} from '../HistoriqueArrivees/mouvementsProduits';
import MouvementsProduitTable from '../HistoriqueArrivees/MouvementsProduitTable';
import './HistoriqueProduitModal.css';

const ANNEE_COURANTE = new Date().getFullYear();
const FONT = "'Inter Variable', system-ui, sans-serif";

export const ONGLETS = [
  { cle: 'tous', label: 'Tous' },
  ...TYPES_MOUVEMENT.map(t => ({ cle: t.categorie, label: t.pluriel })),
];

const COULEURS = {
  entrees: cssVar('--color-primary-dark'),
  ajustements: cssVar('--color-sky'),
  sorties: cssVar('--color-rose'),
  corrections: cssVar('--color-text-muted'),
};

const actifsPour = (onglet) => (onglet === 'tous' ? TOUS_ACTIFS : { ...AUCUN_ACTIF, [onglet]: true });

const HistoriqueProduitModal = ({ show, onClose, produit }) => {
  const [annee, setAnnee] = useState(ANNEE_COURANTE);
  const [annees, setAnnees] = useState([ANNEE_COURANTE]);
  const [onglet, setOnglet] = useState('tous');
  const [data, setData] = useState(null);
  const [erreur, setErreur] = useState(null);
  const idProduit = produit?.id_produit ?? null;

  // Chaque ouverture repart de l'année en cours et de l'onglet « Tous »
  useEffect(() => {
    if (show) { setAnnee(ANNEE_COURANTE); setOnglet('tous'); }
  }, [show, idProduit]);

  useEffect(() => {
    if (!show) return undefined;
    const controller = new AbortController();
    fetchAnneesDisponibles(controller.signal)
      .then(r => { if (r) setAnnees(anneesEntre(r.minYear, Math.max(r.maxYear, ANNEE_COURANTE))); })
      .catch(() => { /* on garde l'année en cours */ });
    return () => controller.abort();
  }, [show]);

  useEffect(() => {
    if (!show || idProduit === null) return undefined;
    const controller = new AbortController();
    setData(null);
    setErreur(null);
    fetchHistoriqueProduit(idProduit, annee, controller.signal)
      .then(r => { if (r) setData(r); })
      .catch(e => setErreur(e.message));
    return () => controller.abort();
  }, [show, idProduit, annee]);

  const actifs = useMemo(() => actifsPour(onglet), [onglet]);
  const compte = useMemo(() => compterParCategorie(data?.mouvements), [data]);
  const mouvements = useMemo(() => filtrerMouvements(data?.mouvements, actifs), [data, actifs]);
  const series = useMemo(() => seriesMensuelles(data?.mois, actifs), [data, actifs]);
  const unite = uniteProduit(produit?.nom_produit);

  const options = useMemo(() => ({
    chart: { type: 'bar', toolbar: { show: false }, fontFamily: FONT, animations: { enabled: false } },
    colors: series.map(s => COULEURS[s.categorie]),
    plotOptions: { bar: { columnWidth: series.length > 1 ? '70%' : '40%', borderRadius: 3 } },
    dataLabels: { enabled: false },
    legend: { position: 'top', horizontalAlign: 'left', markers: { shape: 'circle' } },
    grid: { borderColor: cssVar('--color-border'), strokeDashArray: 3 },
    xaxis: { categories: MOIS_COURTS, axisTicks: { show: false } },
    yaxis: { labels: { formatter: v => fmt(Math.round(v)) } },
    tooltip: { shared: true, intersect: false, y: { formatter: v => `${fmt(v)} ${libelleUnite(unite, v)}` } },
  }), [series, unite]);

  const totaux = data?.totaux;
  const aDesMouvements = (data?.mouvements?.length || 0) > 0;

  return (
    <AppModal
      show={show}
      onClose={onClose}
      size="xl"
      closeOnBackdrop
      icon={<FaHistory />}
      title={`Historique : ${produit?.nom_produit || ''}`}
      subtitle="Entrées, entrées ajustement et sorties du produit"
      footer={<button type="button" className="add-modal-cancel-btn" onClick={onClose}>Fermer</button>}
    >
      <div className="hpm-root">
        <div className="hpm-toolbar">
          <div className="hpm-onglets" role="tablist" aria-label="Type de mouvement">
            {ONGLETS.map(o => (
              <button
                key={o.cle}
                type="button"
                role="tab"
                aria-selected={onglet === o.cle}
                className={`hpm-onglet hpm-onglet-${o.cle} ${onglet === o.cle ? 'active' : ''}`}
                onClick={() => setOnglet(o.cle)}
              >
                {o.label}
                <span className="hpm-compte">{compte[o.cle]}</span>
              </button>
            ))}
          </div>
          <label className="hpm-annee">
            Année
            <select value={annee} onChange={e => setAnnee(Number(e.target.value))}>
              {annees.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>

        {erreur && <div className="hpm-message" role="alert">Erreur : {erreur}</div>}
        {!erreur && !data && <div className="hpm-message">Chargement de l'historique {annee}…</div>}

        {data && (
          <>
            <div className="hpm-kpis">
              {TYPES_MOUVEMENT.map(t => (
                <div key={t.categorie} className={`hpm-kpi hpm-kpi-${t.categorie}`}>
                  <span className="hpm-kpi-label">{t.pluriel}</span>
                  <span className="hpm-kpi-valeur">{t.sens < 0 ? '−' : ''}{fmt(totaux[t.categorie])}<span className="hpm-kpi-unite">{'\u00a0'}{libelleUnite(unite, totaux[t.categorie])}</span></span>
                </div>
              ))}
              <div className="hpm-kpi">
                <span className="hpm-kpi-label">Solde de l'année</span>
                <span className="hpm-kpi-valeur">{totaux.solde < 0 ? '−' : ''}{fmt(Math.abs(totaux.solde))}<span className="hpm-kpi-unite">{'\u00a0'}{libelleUnite(unite, totaux.solde)}</span></span>
              </div>
              <div className="hpm-kpi">
                <span className="hpm-kpi-label">Stock actuel</span>
                <span className="hpm-kpi-valeur">{fmt(data.produit.quantite_en_stock)}<span className="hpm-kpi-unite">{'\u00a0'}{libelleUnite(unite, data.produit.quantite_en_stock)}</span></span>
              </div>
            </div>

            {aDesMouvements ? (
              <div className="hpm-chart">
                <Chart key={`${idProduit}-${annee}-${onglet}`} options={options} series={series} type="bar" height={240} />
              </div>
            ) : (
              <div className="hpm-message">Aucun mouvement pour ce produit en {annee}.</div>
            )}

            {aDesMouvements && (
              <MouvementsProduitTable
                theme="clair"
                afficherStock
                unite={unite}
                mouvements={mouvements}
                vide="Aucun mouvement de ce type sur l'année."
              />
            )}
          </>
        )}
      </div>
    </AppModal>
  );
};

export default HistoriqueProduitModal;
