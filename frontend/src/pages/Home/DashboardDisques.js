// Disques SSD / HDD du parc, lus par le serveur dans les caractéristiques des PC.
// Même présentation que l'état du parc (styles dparc-*) : chaque chiffre est
// cliquable et filtre la liste des PC concernés.

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Chart from 'react-apexcharts';
import { FaHdd, FaServer, FaDatabase, FaExclamationTriangle, FaLayerGroup, FaQuestionCircle } from 'react-icons/fa';
import { fetchDisques } from '../../services/api';
import { getChartTheme, darkChartBase } from '../../styles/chartTheme';
import './DashboardParc.css';
import './DashboardDisques.css';

// Deux couleurs de catégorie, distinctes des couleurs de priorité de l'état du parc.
export const COULEURS = { SSD: '#338ced', HDD: '#00a888' };

const CONFIGURATIONS = [
  { cle: 'ssd_seul', libelle: 'SSD seul', Icone: FaHdd },
  { cle: 'ssd_hdd', libelle: 'SSD + HDD', Icone: FaLayerGroup },
  { cle: 'hdd_seul', libelle: 'HDD seul', Icone: FaDatabase },
  { cle: 'inconnue', libelle: 'Disque non renseigné', Icone: FaQuestionCircle },
];

const FILTRE_HDD = { type: 'hdd', libelle: 'PC avec un disque dur (données à récupérer avant remplacement)' };

const INDICATEURS = [
  { cle: 'ssd', libelle: 'SSD', Icone: FaHdd, couleur: COULEURS.SSD, filtre: { type: 'ssd', libelle: 'PC avec un SSD' } },
  { cle: 'hdd', libelle: 'HDD (disques durs)', Icone: FaDatabase, couleur: COULEURS.HDD, filtre: FILTRE_HDD },
  { cle: 'disques', libelle: 'Disques au total', Icone: FaServer, filtre: { type: 'tous', libelle: 'Tous les PC' } },
  { cle: 'a_verifier', libelle: 'Capacités à vérifier', Icone: FaExclamationTriangle,
    filtre: { type: 'verifier', libelle: 'Capacités à vérifier' } },
];

export const correspond = (filtre, pc) => {
  switch (filtre.type) {
    case 'ssd': return pc.ssd_go !== null;
    case 'hdd': return pc.hdd_go !== null;
    case 'verifier': return pc.a_verifier.length > 0;
    case 'configuration': return pc.configuration === filtre.valeur;
    case 'capacite': {
      const go = filtre.disque === 'SSD' ? pc.ssd_go : pc.hdd_go;
      const douteux = filtre.disque === 'SSD' ? pc.ssd_douteux : pc.hdd_douteux;
      return go === filtre.valeur && !douteux;
    }
    default: return true;
  }
};

export const libelleCapacite = (go) => {
  if (go === null || go === undefined) return '—';
  return go >= 1000 ? `${String(go / 1000).replace('.', ',')} To` : `${go} Go`;
};

const pourcentage = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

const DashboardDisques = () => {
  const theme = useMemo(getChartTheme, []);
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [filtre, setFiltre] = useState(FILTRE_HDD);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      setDonnees(await fetchDisques());
    } catch (err) {
      setErreur(err.message || 'Impossible de charger les disques.');
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const capacites = useMemo(() => donnees?.capacites ?? [], [donnees]);

  const graphique = useMemo(() => {
    const base = darkChartBase(theme);
    return {
      series: [{ name: 'PC', data: capacites.map(c => c.pc) }],
      options: {
        ...base,
        chart: {
          ...base.chart,
          type: 'bar',
          toolbar: { show: false },
          animations: { enabled: false },
          events: {
            dataPointSelection: (_e, _ctx, { dataPointIndex }) => {
              const c = capacites[dataPointIndex];
              if (!c) return;
              setFiltre({ type: 'capacite', disque: c.type, valeur: c.capacite_go, libelle: `PC avec un ${c.libelle}` });
            },
          },
        },
        colors: capacites.map(c => COULEURS[c.type]),
        plotOptions: {
          bar: {
            horizontal: true,
            distributed: true,
            barHeight: '62%',
            borderRadius: 4,
            borderRadiusApplication: 'end',
            dataLabels: { position: 'top' },
          },
        },
        dataLabels: {
          enabled: true,
          offsetX: 28,
          style: { colors: [theme.text], fontSize: '12px', fontWeight: 600 },
          formatter: (v) => `${v} PC`,
        },
        xaxis: {
          categories: capacites.map(c => c.libelle),
          axisBorder: { color: theme.grid },
          axisTicks: { show: false },
          labels: { style: { colors: theme.textSub }, formatter: (v) => Math.round(v) },
          title: { text: 'Nombre de PC', style: { color: theme.textSub, fontWeight: 500 } },
        },
        yaxis: { labels: { style: { colors: theme.textSub, fontSize: '12px' } } },
        grid: { ...base.grid, yaxis: { lines: { show: false } }, padding: { right: 40 } },
        legend: { show: false },
        tooltip: {
          theme: 'dark',
          y: { formatter: (v) => `${v} PC`, title: { formatter: () => '' } },
        },
        states: { active: { filter: { type: 'none' } } },
      },
    };
  }, [capacites, theme]);

  const liste = useMemo(
    () => (donnees?.postes ?? []).filter(pc => correspond(filtre, pc)),
    [donnees, filtre],
  );

  if (chargement) {
    return (
      <div className="dash-card dash-card--state dparc">
        <div className="dparc-spinner" aria-hidden="true" />
        <p className="dparc-muted">Comptage des disques en cours...</p>
      </div>
    );
  }

  if (erreur) {
    return (
      <div className="dash-card dash-card--state dparc">
        <p className="dparc-muted">⚠️ {erreur}</p>
        <button type="button" className="dparc-bouton" onClick={charger}>Réessayer</button>
      </div>
    );
  }

  const totalPC = donnees?.total_pc ?? 0;
  if (totalPC === 0) {
    return (
      <div className="dash-card dash-card--state dparc">
        <FaHdd className="dparc-vide-icone" aria-hidden="true" />
        <p className="dparc-muted">Aucun PC dans l'inventaire.</p>
      </div>
    );
  }

  const estActif = (f) => filtre.type === f.type && filtre.valeur === f.valeur;

  return (
    <div className="dash-card dparc ddisq">
      <div className="dash-header">
        <div className="dparc-titre">
          <div className="dparc-titre-icone" aria-hidden="true"><FaHdd /></div>
          <div>
            <h3 className="dash-title">Disques SSD / HDD</h3>
            <p className="dash-subtitle">
              {donnees.indicateurs.disques} disques sur {totalPC} PC, lus dans leurs caractéristiques
            </p>
          </div>
        </div>
      </div>

      {/* Chiffres clés */}
      <div className="dparc-indicateurs">
        {INDICATEURS.map(({ cle, libelle, Icone, couleur, filtre: f }) => {
          const valeur = donnees.indicateurs[cle];
          const alerte = cle === 'a_verifier' && valeur > 0;
          return (
            <button
              key={cle}
              type="button"
              className={`dparc-indicateur${estActif(f) ? ' is-actif' : ''}${alerte ? ' ddisq-alerte' : ''}`}
              onClick={() => setFiltre(f)}
              aria-pressed={estActif(f)}
            >
              <Icone className="dparc-indicateur-icone" style={couleur ? { color: couleur } : undefined} aria-hidden="true" />
              <span className="dparc-indicateur-valeur">{valeur}</span>
              <span className="dparc-indicateur-libelle">{libelle}</span>
              <span className="dparc-indicateur-part">
                {cle === 'ssd' || cle === 'hdd'
                  ? `dans ${pourcentage(valeur, totalPC)} % des PC`
                  : cle === 'disques' ? `${totalPC} PC` : 'fautes de frappe probables'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Configurations */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">Configuration des PC</h4>
        <div className="dparc-priorites">
          {CONFIGURATIONS.map(({ cle, libelle, Icone }) => {
            const f = { type: 'configuration', valeur: cle, libelle: `PC en ${libelle}` };
            const n = donnees.configurations[cle];
            return (
              <button
                key={cle}
                type="button"
                className={`dparc-priorite${estActif(f) ? ' is-actif' : ''}`}
                onClick={() => setFiltre(f)}
                aria-pressed={estActif(f)}
              >
                <Icone className="dparc-priorite-icone ddisq-config-icone" aria-hidden="true" />
                <span className="dparc-priorite-libelle">{libelle}</span>
                <span className="dparc-priorite-valeur">{n}</span>
                <span className="dparc-priorite-part">{pourcentage(n, totalPC)} %</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Capacités */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">Disques par type et capacité</h4>
        <div className="ddisq-legende">
          {Object.entries(COULEURS).map(([type, couleur]) => (
            <span key={type} className="ddisq-legende-item">
              <span className="ddisq-pastille" style={{ background: couleur }} aria-hidden="true" />
              {type === 'SSD' ? 'SSD' : 'HDD (disque dur)'}
            </span>
          ))}
          <span className="dparc-aide ddisq-legende-aide">Cliquez sur une barre pour voir les PC.</span>
        </div>
        <div className="ddisq-graphique">
          <Chart options={graphique.options} series={graphique.series} type="bar" height={Math.max(220, capacites.length * 46)} />
        </div>
      </div>

      {/* Liste des PC du filtre choisi */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">
          {filtre.libelle} <span className="dparc-compte">({liste.length})</span>
        </h4>
        {liste.length === 0 ? (
          <p className="dparc-muted">Aucun PC dans cette catégorie.</p>
        ) : (
          <div className="dparc-table-conteneur">
            <table className="dparc-table">
              <thead>
                <tr>
                  <th scope="col">N°</th>
                  <th scope="col">Utilisateur</th>
                  <th scope="col">Code PC</th>
                  <th scope="col">Équipe</th>
                  <th scope="col">SSD</th>
                  <th scope="col">HDD</th>
                  <th scope="col">Caractéristiques</th>
                </tr>
              </thead>
              <tbody>
                {liste.map(pc => (
                  <tr key={pc.id_materiels}>
                    <td>{pc.id_n ?? '—'}</td>
                    <td>{pc.id_n ? pc.utilisateur : 'En stock'}</td>
                    <td className="dparc-table-code">{pc.code_pc || '—'}</td>
                    <td>{pc.equipe || '—'}</td>
                    <td className="dparc-table-code">{libelleCapacite(pc.ssd_go)}</td>
                    <td className="dparc-table-code">{libelleCapacite(pc.hdd_go)}</td>
                    <td className="dparc-table-carac">
                      {pc.caracteristiques}
                      {pc.a_verifier.length > 0 && (
                        <div className="ddisq-verifier">
                          <FaExclamationTriangle aria-hidden="true" /> {pc.a_verifier.join(' · ')}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default DashboardDisques;
