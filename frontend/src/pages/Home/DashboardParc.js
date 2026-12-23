// État du parc : priorité de renouvellement des PC, calculée par le serveur
// à partir des caractéristiques (processeur, RAM, SSD), du système installé,
// de l'état physique et de la batterie. Chaque chiffre est cliquable et filtre
// la liste des PC concernés ; le choix d'une équipe limite tout le tableau.

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Chart from 'react-apexcharts';
import {
  FaLaptop, FaWindows, FaHdd, FaMemory,
  FaExclamationCircle, FaExclamationTriangle, FaTools, FaCheckCircle, FaQuestionCircle,
  FaArrowCircleUp, FaBatteryQuarter, FaBan, FaTimesCircle, FaTimes,
} from 'react-icons/fa';
import { fetchEtatParc } from '../../services/api';
import { getChartTheme, darkChartBase } from '../../styles/chartTheme';
import './DashboardParc.css';

// Palette de statut (rouge, orange, jaune, vert) + violet pour les processeurs
// non compatibles Windows 11, bleu pour la migration (logicielle, sans achat) et gris pour « à compléter ».
// Couleurs fixes : la couleur suit la priorité, jamais son rang dans la liste.
export const PRIORITES = [
  { cle: 'remplacer', libelle: 'À remplacer en priorité', couleur: '#dc3c3d', Icone: FaExclamationCircle,
    aide: 'PC affecté en mauvais état ou hors service (HS)' },
  { cle: 'remplacer_ensuite', libelle: 'À remplacer ensuite', couleur: '#f18a59', Icone: FaExclamationTriangle,
    aide: 'PC en état moyen' },
  { cle: 'non_compatible_win11', libelle: 'Non compatible Windows 11', couleur: '#9b6ee0', Icone: FaBan,
    aide: 'PC en bon état, mais processeur non pris en charge par Windows 11 (Intel 7e génération ou plus ancien), et Windows 10 n\'est plus mis à jour' },
  { cle: 'migrer_win11', libelle: 'À migrer vers Windows 11', couleur: '#2f7fd8', Icone: FaArrowCircleUp,
    aide: 'Processeur compatible, mais encore sous Windows 10 : mise à jour gratuite, sans racheter de PC' },
  { cle: 'mettre_a_niveau', libelle: 'À mettre à niveau', couleur: '#fbb315', Icone: FaTools,
    aide: 'Processeur compatible, mais SSD de 128 Go ou moins, moins de 8 Go de RAM, ou batterie à remplacer (0H)' },
  { cle: 'ok', libelle: 'OK', couleur: '#0aac23', Icone: FaCheckCircle,
    aide: 'PC en bon état, compatible Windows 11, pas sous Windows 10, SSD, RAM et batterie suffisants' },
  { cle: 'hors_service', libelle: 'Hors service (stock)', couleur: '#64748b', Icone: FaTimesCircle,
    aide: 'PC en stock en mauvais état ou HS : à sortir du parc, personne n\'est à rééquiper' },
  { cle: 'a_completer', libelle: 'À compléter', couleur: '#94a3b8', Icone: FaQuestionCircle,
    aide: 'Processeur non identifié dans les caractéristiques' },
];
const PRIORITE_PAR_CLE = Object.fromEntries(PRIORITES.map(p => [p.cle, p]));
// « À compléter » n'a pas de carte ; la barre et le graphique ne le montrent que
// s'il y a des PC concernés, pour que les totaux restent justes.
const PRIORITES_CARTES = PRIORITES.filter(p => p.cle !== 'a_completer');

const INDICATEURS = [
  { cle: 'non_compatibles_win11', libelle: 'PC non compatibles Windows 11', Icone: FaWindows,
    filtre: { type: 'win11', libelle: 'PC non compatibles Windows 11' } },
  { cle: 'sous_windows10', libelle: 'PC encore sous Windows 10', Icone: FaWindows,
    filtre: { type: 'win10', libelle: 'PC encore sous Windows 10' } },
  { cle: 'ssd_petit', libelle: 'SSD de 128 Go ou moins', Icone: FaHdd,
    filtre: { type: 'ssd', libelle: 'PC avec un SSD de 128 Go ou moins' } },
  { cle: 'ram_faible', libelle: '4 Go de RAM ou moins', Icone: FaMemory,
    filtre: { type: 'ram', libelle: 'PC avec 4 Go de RAM ou moins' } },
  { cle: 'batterie_faible', libelle: 'Batteries faibles', Icone: FaBatteryQuarter,
    filtre: { type: 'batterie', libelle: 'PC avec une batterie à remplacer (0H) ou faible (moins de 30 mn)' } },
];

const filtrePriorite = (cle) => ({ type: 'priorite', valeur: cle, libelle: PRIORITE_PAR_CLE[cle].libelle });

// Deux filtres désignent-ils le même élément cliqué ?
export const memeFiltre = (a, b) => Boolean(a && b) && a.type === b.type && a.valeur === b.valeur
  && a.groupe === b.groupe;

// Prédicat d'un filtre de la liste ; mêmes seuils que le serveur.
export const correspond = (filtre, pc) => {
  switch (filtre.type) {
    case 'priorite': return pc.priorite === filtre.valeur;
    case 'win11': return pc.compatible_win11 === false;
    case 'win10': return pc.systeme === 'Windows 10';
    case 'ssd': return pc.ssd_go !== null && pc.ssd_go <= 128;
    case 'ram': return pc.ram_go !== null && pc.ram_go <= 4;
    case 'batterie': return pc.batterie != null;
    case 'groupe': return pc.groupe === filtre.groupe && (!filtre.valeur || pc.priorite === filtre.valeur);
    default: return true;
  }
};

const pourcentage = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

const DashboardParc = () => {
  const theme = useMemo(getChartTheme, []);
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [chargement, setChargement] = useState(true);
  // Élément cliqué ; null : liste des PC cachée. Recliquer sur le même élément la referme.
  const [filtre, setFiltreBrut] = useState(null);
  const setFiltre = useCallback(
    (f) => setFiltreBrut(actuel => (memeFiltre(actuel, f) ? null : f)),
    [],
  );
  // Équipe choisie ('' = tout le parc) ; le serveur recalcule tout pour elle.
  const [equipe, setEquipe] = useState('');
  // Numéro de la dernière demande : la réponse d'un ancien choix d'équipe,
  // arrivée en retard, est ignorée.
  const demande = useRef(0);

  const charger = useCallback(async () => {
    const numero = ++demande.current;
    setChargement(true);
    setErreur(null);
    try {
      const resultat = await fetchEtatParc(equipe);
      if (numero === demande.current) setDonnees(resultat);
    } catch (err) {
      if (numero === demande.current) setErreur(err.message || 'Impossible de charger l\'état du parc.');
    } finally {
      if (numero === demande.current) setChargement(false);
    }
  }, [equipe]);

  useEffect(() => { charger(); }, [charger]);

  const groupes = useMemo(() => donnees?.par_processeur ?? [], [donnees]);

  const priorites = donnees?.par_priorite.a_completer > 0 ? PRIORITES : PRIORITES_CARTES;

  const graphique = useMemo(() => {
    const base = darkChartBase(theme);
    return {
      series: priorites.map(p => ({ name: p.libelle, data: groupes.map(g => g[p.cle]) })),
      options: {
        ...base,
        chart: {
          ...base.chart,
          type: 'bar',
          stacked: true,
          toolbar: { show: false },
          animations: { enabled: false },
          events: {
            dataPointSelection: (_e, _ctx, { seriesIndex, dataPointIndex }) => {
              const groupe = groupes[dataPointIndex]?.groupe;
              const priorite = priorites[seriesIndex];
              if (!groupe || !priorite) return;
              setFiltre({ type: 'groupe', groupe, valeur: priorite.cle, libelle: `${groupe} — ${priorite.libelle}` });
            },
          },
        },
        colors: priorites.map(p => p.couleur),
        plotOptions: {
          bar: {
            columnWidth: '55%',
            borderRadius: 4,
            borderRadiusApplication: 'end',
            borderRadiusWhenStacked: 'last',
            dataLabels: { total: { enabled: true, offsetY: -4, style: { color: theme.text, fontSize: '12px', fontWeight: 600 } } },
          },
        },
        // Espace de 2 px entre les segments empilés.
        stroke: { show: true, width: 2, colors: [theme.bg] },
        dataLabels: { enabled: false },
        xaxis: {
          categories: groupes.map(g => g.groupe),
          axisBorder: { color: theme.grid },
          axisTicks: { show: false },
          labels: { style: { colors: theme.textSub, fontSize: '12px' } },
        },
        yaxis: {
          labels: { style: { colors: theme.textSub }, formatter: (v) => Math.round(v) },
          title: { text: 'Nombre de PC', style: { color: theme.textSub, fontWeight: 500 } },
        },
        grid: { ...base.grid, xaxis: { lines: { show: false } } },
        legend: { ...base.legend, position: 'bottom', markers: { shape: 'circle' }, itemMargin: { horizontal: 10, vertical: 4 } },
        tooltip: {
          theme: 'dark',
          shared: false,
          intersect: true,
          y: { formatter: (v) => `${v} PC` },
        },
        states: { active: { filter: { type: 'none' } } },
      },
    };
  }, [groupes, priorites, theme, setFiltre]);

  const liste = useMemo(
    () => (filtre ? (donnees?.postes ?? []).filter(pc => correspond(filtre, pc)) : []),
    [donnees, filtre],
  );

  // Spinner au premier chargement seulement : au changement d'équipe, les
  // chiffres précédents restent affichés (atténués) jusqu'à la réponse.
  if (chargement && !donnees) {
    return (
      <div className="dash-card dash-card--state dparc">
        <div className="dparc-spinner" aria-hidden="true" />
        <p className="dparc-muted">Analyse du parc en cours...</p>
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

  const total = donnees?.total ?? 0;
  if (total === 0 && !equipe) {
    return (
      <div className="dash-card dash-card--state dparc">
        <FaLaptop className="dparc-vide-icone" aria-hidden="true" />
        <p className="dparc-muted">Aucun PC dans l'inventaire.</p>
      </div>
    );
  }

  const estActif = (f) => memeFiltre(filtre, f);
  const nbARemplacer = donnees.par_priorite.remplacer ?? 0;

  return (
    <div className={`dash-card dparc${chargement ? ' is-chargement' : ''}`} aria-busy={chargement}>
      <div className="dash-header">
        <div className="dparc-titre">
          <div className="dparc-titre-icone" aria-hidden="true"><FaLaptop /></div>
          <div>
            <div className="dparc-titre-ligne">
              <h3 className="dash-title">État du parc</h3>
              <span className="dparc-total" title={`${total} PC analysés`}>
                <span className="dparc-total-valeur">{total}</span>
                <span className="dparc-total-libelle">PC{equipe ? ` · ${equipe}` : ''}</span>
              </span>
            </div>
            <p className="dash-subtitle">
              Renouvellement et mises à niveau des PC
              {equipe ? `, analysés dans l'équipe ${equipe}` : ', analysés d\'après leur état et leurs caractéristiques'}
            </p>
          </div>
        </div>
        <label className="dparc-equipe">
          <span className="dparc-equipe-libelle">Équipe</span>
          <select
            className="dparc-equipe-select"
            value={equipe}
            onChange={(e) => setEquipe(e.target.value)}
          >
            <option value="">Tout le parc</option>
            {(donnees?.equipes ?? []).map(nom => <option key={nom} value={nom}>{nom}</option>)}
          </select>
        </label>
      </div>

      {/* Chiffres clés */}
      <div className="dparc-indicateurs">
        {INDICATEURS.map(({ cle, libelle, Icone, filtre: f }) => {
          const valeur = donnees.indicateurs[cle];
          return (
            <button
              key={cle}
              type="button"
              className={`dparc-indicateur${estActif(f) ? ' is-actif' : ''}`}
              onClick={() => setFiltre(f)}
              aria-pressed={estActif(f)}
            >
              <Icone className="dparc-indicateur-icone" aria-hidden="true" />
              <span className="dparc-indicateur-valeur">{valeur}</span>
              <span className="dparc-indicateur-libelle">{libelle}</span>
              <span className="dparc-indicateur-part">{pourcentage(valeur, total)} % du parc</span>
            </button>
          );
        })}
      </div>

      {/* Répartition par priorité */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">Priorité de renouvellement</h4>
        <div className="dparc-barre" role="img"
          aria-label={priorites.map(p => `${p.libelle} : ${donnees.par_priorite[p.cle]}`).join(', ')}>
          {priorites.filter(p => donnees.par_priorite[p.cle] > 0).map(p => (
            <div
              key={p.cle}
              className="dparc-barre-segment"
              style={{ flexGrow: donnees.par_priorite[p.cle], background: p.couleur }}
              title={`${p.libelle} : ${donnees.par_priorite[p.cle]} PC`}
            />
          ))}
        </div>
        <div className="dparc-priorites">
          {PRIORITES_CARTES.map(p => {
            const f = filtrePriorite(p.cle);
            const n = donnees.par_priorite[p.cle] ?? 0;
            return (
              <button
                key={p.cle}
                type="button"
                className={`dparc-priorite${estActif(f) ? ' is-actif' : ''}`}
                onClick={() => setFiltre(f)}
                aria-pressed={estActif(f)}
                title={p.aide}
              >
                <p.Icone className="dparc-priorite-icone" style={{ color: p.couleur }} aria-hidden="true" />
                <span className="dparc-priorite-libelle">{p.libelle}</span>
                <span className="dparc-priorite-valeur">{n}</span>
                <span className="dparc-priorite-part">{pourcentage(n, total)} %</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Répartition par processeur */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">PC par génération de processeur</h4>
        <p className="dparc-aide">
          Windows 11 demande un Intel de 8e génération ou plus récent ; Windows 10 n'est plus mis à jour depuis
          octobre 2025. Cliquez sur un segment pour voir les PC.
        </p>
        <div className="dparc-graphique">
          <Chart options={graphique.options} series={graphique.series} type="bar" height={320} />
        </div>
      </div>

      {/* Liste des PC de l'élément cliqué, cachée tant que rien n'est choisi (comme Dashboard Marques) */}
      {!filtre ? (
        <p className="dparc-aide dparc-astuce">
          Cliquez sur un chiffre clé, une priorité ou un segment du graphique pour afficher la liste des PC
          {nbARemplacer > 0 && (
            <>
              , ou{' '}
              <button type="button" className="dparc-lien" onClick={() => setFiltre(filtrePriorite('remplacer'))}>
                {nbARemplacer > 1 ? `voir les ${nbARemplacer} PC` : 'voir le PC'} à remplacer en priorité
              </button>
            </>
          )}
          .
        </p>
      ) : (
      <section className="dparc-section" aria-label={filtre.libelle}>
        <div className="dparc-liste-entete">
          <h4 className="dparc-section-titre">
            {filtre.libelle} <span className="dparc-compte">({liste.length})</span>
          </h4>
          <button type="button" className="dparc-fermer" onClick={() => setFiltreBrut(null)} aria-label="Fermer la liste des PC">
            <FaTimes aria-hidden="true" />
          </button>
        </div>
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
                  <th scope="col">Caractéristiques</th>
                  <th scope="col">Système</th>
                  <th scope="col">Pourquoi</th>
                </tr>
              </thead>
              <tbody>
                {liste.map(pc => {
                  const p = PRIORITE_PAR_CLE[pc.priorite];
                  return (
                    <tr key={pc.id_materiels}>
                      <td>{pc.id_n ?? '—'}</td>
                      <td>{pc.id_n ? pc.utilisateur : 'En stock'}</td>
                      <td className="dparc-table-code">{pc.code_pc || '—'}</td>
                      <td>{pc.equipe || '—'}</td>
                      <td className="dparc-table-carac">{pc.caracteristiques}</td>
                      <td className="dparc-table-systeme">
                        {pc.systeme}
                        {pc.systeme_deduit && (
                          <span className="dparc-deduit" title="Non saisi sur la fiche : déduit du processeur"> (déduit)</span>
                        )}
                      </td>
                      <td>
                        <span className="dparc-pastille">
                          <p.Icone style={{ color: p.couleur }} aria-hidden="true" /> {p.libelle}
                        </span>
                        {pc.raisons.length > 0 && <div className="dparc-raisons">{pc.raisons.join(' · ')}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
};

export default DashboardParc;
