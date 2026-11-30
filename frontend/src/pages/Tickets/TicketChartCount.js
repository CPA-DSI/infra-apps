/**
 * TicketChartCount - Statistiques des tickets (page d'accueil)
 *
 * - une carte par statut (nombre et part du total) et le total ;
 * - trois graphiques ApexCharts : évolution mensuelle (créés / résolus sur
 *   12 mois), statuts par priorité et délai moyen de résolution par priorité ;
 * - le tableau des derniers tickets.
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Chart from 'react-apexcharts';

import { MdConfirmationNumber, MdTrendingUp, MdAccessTime, MdCheckCircle, MdCancel, MdRefresh, MdErrorOutline } from 'react-icons/md';
import { FaTicketAlt } from 'react-icons/fa';
import DataTable from 'react-data-table-component';

import { getTickets } from '../../services/api';
import { cssVar } from '../../styles/cssVar';
import { tableStyles, paginationOptions } from '../../styles/dataTableTheme';
import { toneClass } from '../../utils/tones';
import { STATUS_CONFIG as TICKET_STATUS_CONFIG, TICKET_STATUSES, PRIORITY_CONFIG } from './ticketConfig';
import './Tickets.css';

// ============================================================================
// CONSTANTES & CONFIGURATION
// ============================================================================

/** Statuts suivis (couleurs : tonalités de styles/tones.css) */
const STATUS_CONFIG = Object.freeze(
  Object.fromEntries(TICKET_STATUSES.map((key) => [key, TICKET_STATUS_CONFIG[key]]))
);

const STATUS_KEYS = Object.freeze([...TICKET_STATUSES]);

/** Icône de chaque carte de statut */
const STATUS_ICONS = Object.freeze({
  NOUVEAU: MdTrendingUp,
  EN_COURS: MdAccessTime,
  RESOLU: MdCheckCircle,
  FERME: MdCancel,
});

/** Priorités, de la plus à la moins urgente (axe du graphique par priorité) */
const PRIORITY_KEYS = Object.freeze(['URGENTE', 'HAUTE', 'MOYENNE', 'BASSE']);

/** Statuts comptés comme « traités » dans l'évolution mensuelle */
const DONE_STATUSES = Object.freeze(['RESOLU', 'FERME']);

/** Nombre de mois affichés dans l'évolution mensuelle */
const MONTHS_SHOWN = 12;

/** Thème commun des tableaux, en-têtes plus compacts */
const TABLE_STYLES = tableStyles({
  // Par défaut « display: table » : le tableau prend la largeur de son texte le
  // plus long et déborde du bloc ; en bloc, il s'adapte (textes tronqués).
  tableWrapper: { style: { display: 'block' } },
  headCells: { style: { fontSize: '0.72rem', paddingLeft: '14px', paddingRight: '14px' } },
  rows: { style: { fontSize: '13px' } },
});

const INITIAL_STATS = Object.freeze({
  ...Object.fromEntries(STATUS_KEYS.map((key) => [key, 0])),
  total: 0,
});

const ANIMATION_DURATION_MS = 800;

const ERROR_MESSAGES = Object.freeze({
  FETCH_FAILED: 'Impossible de charger les statistiques. Veuillez réessayer.',
  INVALID_DATA: 'Les données reçues sont invalides.',
});

const FONT = "'Inter Variable', system-ui, sans-serif";

// ============================================================================
// FONCTIONS UTILITAIRES (PURES)
// ============================================================================

/** Horodatage d'une date, ou null si absente / invalide. */
const toTime = (value) => {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
};

const formatDate = (value) => {
  const time = toTime(value);
  return time === null ? '—' : new Date(time).toLocaleDateString('fr-FR');
};

/** Couleur pleine d'une tonalité, résolue pour ApexCharts. */
const toneColor = (tone) => cssVar(tone === 'neutral' ? '--color-text-sub' : `--color-${tone}`);

/**
 * Compte les tickets par statut. Le total est la somme des cartes affichées :
 * un statut inconnu ne doit pas gonfler le total sans apparaître à l'écran.
 */
const calculateTicketStats = (tickets) => {
  const stats = { ...INITIAL_STATS };
  if (!Array.isArray(tickets)) return stats;

  const unclassified = [];
  for (const ticket of tickets) {
    if (STATUS_CONFIG[ticket.statut]) stats[ticket.statut]++;
    else unclassified.push(ticket.statut);
  }
  stats.total = STATUS_KEYS.reduce((sum, key) => sum + stats[key], 0);

  if (unclassified.length > 0) {
    console.warn(
      `TicketChartCount: ${unclassified.length} ticket(s) avec un statut non reconnu, exclus des statistiques :`,
      unclassified
    );
  }
  return stats;
};

/**
 * Pourcentage par statut, méthode du plus grand reste : la somme des cartes
 * vaut toujours exactement 100 (33/33/33 => 34/33/33 et non 99 %).
 */
const calculatePercentages = (stats) => {
  const percentages = Object.fromEntries(STATUS_KEYS.map((key) => [key, 0]));
  if (!stats.total) return percentages;

  const raw = STATUS_KEYS.map((key) => (stats[key] / stats.total) * 100);
  STATUS_KEYS.forEach((key, i) => { percentages[key] = Math.floor(raw[i]); });

  const missing = 100 - STATUS_KEYS.reduce((sum, key) => sum + percentages[key], 0);
  const byRemainder = STATUS_KEYS
    .map((key, i) => ({ key, remainder: raw[i] - percentages[key] }))
    .sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < missing; i++) percentages[byRemainder[i].key] += 1;

  return percentages;
};

/**
 * Tickets créés et traités (résolus ou fermés) par mois, sur les
 * `months` derniers mois, mois courant inclus.
 * Date de traitement : date de fermeture si l'API la fournit, sinon date de
 * dernière mise à jour du ticket (approximation).
 */
const buildMonthlySeries = (tickets, now = new Date(), months = MONTHS_SHOWN) => {
  const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  const categories = [];
  for (let i = 0; i < months; i++) {
    const month = new Date(start.getFullYear(), start.getMonth() + i, 1);
    categories.push(month.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }));
  }
  const created = new Array(months).fill(0);
  const resolved = new Array(months).fill(0);

  const monthIndex = (time) => {
    if (time === null) return -1;
    const date = new Date(time);
    const index = (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
    return index >= 0 && index < months ? index : -1;
  };

  for (const ticket of Array.isArray(tickets) ? tickets : []) {
    const createdAt = monthIndex(toTime(ticket.dateCreation));
    if (createdAt >= 0) created[createdAt]++;

    if (DONE_STATUSES.includes(ticket.statut)) {
      const doneAt = monthIndex(toTime(ticket.fermeture?.dateFermeture ?? ticket.dateMaj));
      if (doneAt >= 0) resolved[doneAt]++;
    }
  }

  return { categories, created, resolved };
};

/**
 * Délai moyen (en heures) entre création et fermeture, par priorité.
 * Seuls les tickets ayant une fiche de fermeture sont pris en compte.
 */
const buildResolutionDelays = (tickets) => {
  const sums = PRIORITY_KEYS.map(() => 0);
  const counts = PRIORITY_KEYS.map(() => 0);

  for (const ticket of Array.isArray(tickets) ? tickets : []) {
    const row = PRIORITY_KEYS.indexOf(ticket.priorite);
    const createdAt = toTime(ticket.dateCreation);
    const closedAt = toTime(ticket.fermeture?.dateFermeture);
    if (row < 0 || createdAt === null || closedAt === null || closedAt < createdAt) continue;
    sums[row] += (closedAt - createdAt) / 3600000;
    counts[row]++;
  }

  return {
    categories: PRIORITY_KEYS.map((key) => PRIORITY_CONFIG[key].label),
    averages: sums.map((sum, i) => (counts[i] ? Math.round((sum / counts[i]) * 10) / 10 : 0)),
    counts,
  };
};

/** Durée en heures => « 45 min », « 5 h », « 2 j 3 h ». */
const formatDelay = (hours) => {
  if (!(hours > 0)) return '0 h';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  const rounded = Math.round(hours);
  const days = Math.floor(rounded / 24);
  const rest = rounded % 24;
  if (!days) return `${rest} h`;
  return rest ? `${days} j ${rest} h` : `${days} j`;
};

/** Nombre de tickets par priorité (lignes) et par statut (séries empilées). */
const buildPriorityMatrix = (tickets) => {
  const counts = Object.fromEntries(STATUS_KEYS.map((status) => [status, PRIORITY_KEYS.map(() => 0)]));
  for (const ticket of Array.isArray(tickets) ? tickets : []) {
    const row = PRIORITY_KEYS.indexOf(ticket.priorite);
    if (row >= 0 && counts[ticket.statut]) counts[ticket.statut][row]++;
  }
  return {
    categories: PRIORITY_KEYS.map((key) => PRIORITY_CONFIG[key].label),
    series: STATUS_KEYS.map((status) => ({ name: STATUS_CONFIG[status].label, data: counts[status] })),
  };
};

const easeOutCubic = (progress) => 1 - Math.pow(1 - progress, 3);

const interpolateStats = (from, to, progress) => {
  const eased = easeOutCubic(progress);
  const result = {};
  for (const key of [...STATUS_KEYS, 'total']) {
    result[key] = Math.round(from[key] + (to[key] - from[key]) * eased);
  }
  return result;
};

// ============================================================================
// HOOKS
// ============================================================================

/** Fait défiler les compteurs de leur valeur actuelle vers `targetStats`. */
const useAnimatedStats = (targetStats, isLoading) => {
  const [animatedStats, setAnimatedStats] = useState(INITIAL_STATS);
  const currentRef = useRef(INITIAL_STATS);

  useEffect(() => {
    if (isLoading) {
      currentRef.current = INITIAL_STATS;
      setAnimatedStats(INITIAL_STATS);
      return undefined;
    }

    const from = currentRef.current;
    let frame = null;
    let startTime = null;

    const step = (timestamp) => {
      if (startTime === null) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / ANIMATION_DURATION_MS, 1);
      const next = progress >= 1 ? targetStats : interpolateStats(from, targetStats, progress);
      currentRef.current = next;
      setAnimatedStats(next);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    return () => cancelAnimationFrame(frame);
  }, [targetStats, isLoading]);

  return animatedStats;
};

/** Chargement des tickets ; seule la réponse de la dernière requête est retenue. */
const useTicketLoader = () => {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestIdRef = useRef(0);

  const fetchTickets = useCallback(async (isManualRefresh) => {
    const requestId = ++requestIdRef.current;
    const isLatest = () => requestId === requestIdRef.current;

    if (isManualRefresh) setIsRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const data = await getTickets();
      if (!Array.isArray(data)) throw new Error('INVALID_DATA');
      if (isLatest()) setTickets(data);
    } catch (err) {
      if (!isLatest()) return;
      console.error('Erreur lors de la récupération des tickets:', err);
      // getTickets() renvoie déjà une Error au message lisible (services/api.js).
      setError(err.message === 'INVALID_DATA'
        ? ERROR_MESSAGES.INVALID_DATA
        : (err.message || ERROR_MESSAGES.FETCH_FAILED));
    } finally {
      if (isLatest()) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  // Démontage : les réponses en vol ne sont plus « les dernières ».
  const invalidatePending = useCallback(() => { requestIdRef.current++; }, []);

  useEffect(() => {
    fetchTickets(false);
    return invalidatePending;
  }, [fetchTickets, invalidatePending]);

  const refresh = useCallback(() => fetchTickets(true), [fetchTickets]);

  return { tickets, loading, error, isRefreshing, refresh };
};

// ============================================================================
// COMPOSANTS ENFANTS
// ============================================================================

const StatusCard = React.memo(({ statusKey, count, percentage }) => {
  const config = STATUS_CONFIG[statusKey];
  const Icon = STATUS_ICONS[statusKey];

  return (
    <div
      className={`tcc-stat-card ${toneClass(config.tone)}`}
      style={{ '--tcc-pct': `${percentage}%` }}
      role="figure"
      aria-label={`${config.label}: ${count} tickets (${percentage}%)`}
    >
      <div className="tcc-stat-card__bar" />

      <div className="tcc-stat-card__ring">
        <div className="tcc-stat-card__ring-inner">
          <span className="tcc-stat-card__pct">{percentage}%</span>
        </div>
      </div>

      <div className="tcc-stat-card__label-row">
        <Icon size={16} aria-hidden="true" />
        <span className="tcc-stat-card__label">{config.label}</span>
      </div>

      <div className="tcc-stat-card__count">{count}</div>
    </div>
  );
});
StatusCard.displayName = 'StatusCard';

const StatusBadge = ({ statut }) => {
  const config = TICKET_STATUS_CONFIG[statut];
  if (!config) return statut || '—';
  return <span className={`tck-status-badge tone-chip ${toneClass(config.tone)}`}>{config.label}</span>;
};

const LoadingSpinner = () => (
  <div className="tcc-loading">
    <div className="tcc-loading__spinner" />
    <span className="tcc-loading__text">Chargement...</span>
  </div>
);

const ErrorMessage = React.memo(({ message, onRetry }) => (
  <div role="alert" className="tcc-error">
    <MdErrorOutline size={32} className="tcc-error__icon" aria-hidden="true" />
    <p className="tcc-error__text">{message}</p>
    <button type="button" onClick={onRetry} className="tcc-error__btn">
      Réessayer
    </button>
  </div>
));
ErrorMessage.displayName = 'ErrorMessage';

const RefreshButton = React.memo(({ isRefreshing, onClick }) => (
  <div className="tcc-refresh">
    <button
      type="button"
      onClick={onClick}
      disabled={isRefreshing}
      className={`tcc-refresh__btn ${isRefreshing ? 'is-refreshing' : ''}`.trim()}
      aria-label="Actualiser les statistiques"
      title="Actualiser"
    >
      <MdRefresh size={20} aria-hidden="true" />
    </button>
  </div>
));
RefreshButton.displayName = 'RefreshButton';

const TotalCard = React.memo(({ total }) => (
  <div className="tcc-total">
    <span className="tcc-total__label">Total Tickets</span>
    <div className="tcc-total__count">{total}</div>
  </div>
));
TotalCard.displayName = 'TotalCard';

/** Options ApexCharts communes aux deux graphiques. */
const baseChartOptions = () => ({
  chart: {
    toolbar: { show: false },
    zoom: { enabled: false },
    fontFamily: FONT,
    foreColor: cssVar('--color-text-sub'),
    background: 'transparent',
  },
  dataLabels: { enabled: false },
  grid: { borderColor: 'rgba(100, 116, 139, 0.15)', strokeDashArray: 4 },
  legend: { position: 'top', horizontalAlign: 'right' },
  tooltip: { theme: 'dark' },
});

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

/** Graphique A : tickets créés et traités par mois. */
const MonthlyTrendChart = React.memo(({ tickets }) => {
  const { series, options } = useMemo(() => {
    const { categories, created, resolved } = buildMonthlySeries(tickets);
    const base = baseChartOptions();
    return {
      series: [
        { name: 'Créés', type: 'area', data: created },
        { name: 'Résolus / fermés', type: 'line', data: resolved },
      ],
      options: {
        ...base,
        chart: { ...base.chart, type: 'line' },
        colors: [cssVar('--color-primary'), cssVar('--color-success')],
        stroke: { width: [2.5, 2.5], curve: 'smooth' },
        fill: { type: 'solid', opacity: [0.18, 1] },
        markers: { size: 0, hover: { size: 4 } },
        xaxis: {
          categories,
          labels: { rotate: 0, hideOverlappingLabels: true },
          axisBorder: { show: false },
          axisTicks: { show: false },
          tooltip: { enabled: false },
        },
        yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v) => Math.round(v) } },
        tooltip: { ...base.tooltip, shared: true, intersect: false, y: { formatter: (v) => plural(v, 'ticket') } },
        // Panneau étroit (mobile) : 12 libellés de mois se touchent. Sur un axe de
        // catégories, ApexCharts affiche alors 1 libellé sur round(12 / (2 + 1)) = 4.
        responsive: [{ breakpoint: 576, options: { xaxis: { tickAmount: 2 } } }],
      },
    };
  }, [tickets]);

  return (
    <div className="tcc-chart-panel">
      <h4 className="tcc-chart-panel__title">Évolution sur {MONTHS_SHOWN} mois</h4>
      <Chart type="line" series={series} options={options} height={260} />
    </div>
  );
});
MonthlyTrendChart.displayName = 'MonthlyTrendChart';

/** Graphique B : statuts empilés pour chaque priorité. */
const PriorityStatusChart = React.memo(({ tickets }) => {
  const { series, options } = useMemo(() => {
    const { categories, series: data } = buildPriorityMatrix(tickets);
    const base = baseChartOptions();
    return {
      series: data,
      options: {
        ...base,
        chart: { ...base.chart, type: 'bar', stacked: true },
        colors: STATUS_KEYS.map((key) => toneColor(STATUS_CONFIG[key].tone)),
        // Colonnes verticales : mêmes catégories, côte à côte, que le délai de résolution.
        plotOptions: { bar: { columnWidth: '55%', borderRadius: 3 } },
        xaxis: {
          categories,
          axisBorder: { show: false },
          axisTicks: { show: false },
        },
        yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v) => Math.round(v) } },
        tooltip: { ...base.tooltip, shared: true, intersect: false, y: { formatter: (v) => plural(v, 'ticket') } },
      },
    };
  }, [tickets]);

  return (
    <div className="tcc-chart-panel">
      <h4 className="tcc-chart-panel__title">Statuts par priorité</h4>
      <Chart type="bar" series={series} options={options} height={260} />
    </div>
  );
});
PriorityStatusChart.displayName = 'PriorityStatusChart';

/** Graphique C : délai moyen de résolution par priorité. */
const ResolutionDelayChart = React.memo(({ tickets }) => {
  const config = useMemo(() => {
    const { categories, averages, counts } = buildResolutionDelays(tickets);
    if (counts.every((n) => n === 0)) return null;
    const base = baseChartOptions();
    return {
      series: [{ name: 'Délai moyen', data: averages }],
      options: {
        ...base,
        chart: { ...base.chart, type: 'bar' },
        colors: PRIORITY_KEYS.map((key) => toneColor(PRIORITY_CONFIG[key].tone)),
        plotOptions: { bar: { distributed: true, columnWidth: '55%', borderRadius: 3 } },
        legend: { show: false },
        xaxis: { categories, axisBorder: { show: false }, axisTicks: { show: false } },
        yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v) => formatDelay(v) } },
        tooltip: {
          ...base.tooltip,
          y: {
            formatter: (v, { dataPointIndex }) => (counts[dataPointIndex]
              ? `${formatDelay(v)} (${plural(counts[dataPointIndex], 'ticket')})`
              : 'Aucun ticket résolu'),
          },
        },
      },
    };
  }, [tickets]);

  return (
    <div className="tcc-chart-panel">
      <h4 className="tcc-chart-panel__title">Délai moyen de résolution</h4>
      {config ? (
        <Chart type="bar" series={config.series} options={config.options} height={260} />
      ) : (
        <p className="tcc-chart-panel__empty">Aucun ticket résolu pour le moment.</p>
      )}
    </div>
  );
});
ResolutionDelayChart.displayName = 'ResolutionDelayChart';

// Largeurs minimales (≈ 600 px au total) calées sur la colonne droite du bloc
// en bureau ; en dessous, le tableau défile dans son cadre.
const DATATABLE_COLUMNS = [
  { name: 'N° Ticket', selector: (row) => row.numeroTicket, sortable: true, minWidth: '110px', grow: 1 },
  { name: 'Titre', selector: (row) => row.titre, sortable: true, minWidth: '150px', grow: 2 },
  { name: 'Demandeur', selector: (row) => row.nomDemandeurFormate || row.nomDemandeur || row.demandeur?.utilisateur || row.demandeur?.email_1 || '—', sortable: true, minWidth: '140px', grow: 1.2 },
  {
    name: 'Statut',
    selector: (row) => STATUS_KEYS.indexOf(row.statut),
    cell: (row) => <StatusBadge statut={row.statut} />,
    sortable: true, minWidth: '100px', grow: 0.9, center: true,
  },
  {
    name: 'Créé le',
    // Tri sur l'horodatage ; dates absentes en dernier dans l'ordre décroissant.
    selector: (row) => toTime(row.dateCreation) ?? 0,
    cell: (row) => formatDate(row.dateCreation),
    sortable: true, minWidth: '100px', grow: 0.9, center: true,
  },
];

// ============================================================================
// COMPOSANT PRINCIPAL
// ============================================================================

const TicketChartCount = () => {
  const { tickets, loading, error, isRefreshing, refresh } = useTicketLoader();

  const stats = useMemo(() => calculateTicketStats(tickets), [tickets]);
  const percentages = useMemo(() => calculatePercentages(stats), [stats]);
  const animatedStats = useAnimatedStats(stats, loading);

  const renderContent = () => {
    if (loading) return <LoadingSpinner />;
    if (error) return <ErrorMessage message={error} onRetry={refresh} />;

    return (
      <div className="tcc-content">
        <div className="tcc-chart-section">
          <div className="tcc-stats-grid">
            {STATUS_KEYS.map((key) => (
              <StatusCard
                key={key}
                statusKey={key}
                count={animatedStats[key]}
                percentage={percentages[key]}
              />
            ))}
          </div>
          <TotalCard total={animatedStats.total} />
        </div>

        <div>
          <h4 className="tcc-table-title">Derniers tickets</h4>
          {tickets.length === 0 ? (
            <div className="tcc-empty">
              <div className="tcc-empty__body">
                <div className="tcc-empty__icon" aria-hidden="true">
                  <FaTicketAlt size={48} />
                </div>
                <h3 className="tcc-empty__title">Aucun ticket pour le moment</h3>
                <p className="tcc-empty__text">Les tickets créés apparaîtront ici.</p>
              </div>
            </div>
          ) : (
            <DataTable
              columns={DATATABLE_COLUMNS}
              data={tickets}
              pagination
              paginationPerPage={5}
              paginationRowsPerPageOptions={[5, 10, 20]}
              paginationComponentOptions={paginationOptions}
              progressPending={isRefreshing}
              progressComponent={<LoadingSpinner />}
              customStyles={TABLE_STYLES}
              highlightOnHover
              pointerOnHover
            />
          )}
        </div>

        {tickets.length > 0 && (
          <div className="tcc-charts">
            <MonthlyTrendChart tickets={tickets} />
            <PriorityStatusChart tickets={tickets} />
            <ResolutionDelayChart tickets={tickets} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="tcc-container">
      <div className="tcc-header">
        <div className="tcc-header__main">
          <div className="tcc-header__icon" aria-hidden="true">
            <MdConfirmationNumber size={22} />
          </div>
          <div>
            <h3 className="tcc-header__title">Tickets</h3>
            <span className="tcc-header__subtitle">Répartition par statut</span>
          </div>
        </div>
        <RefreshButton isRefreshing={isRefreshing} onClick={refresh} />
      </div>

      {renderContent()}
    </div>
  );
};

export default TicketChartCount;

export {
  STATUS_CONFIG,
  STATUS_KEYS,
  INITIAL_STATS,
  ERROR_MESSAGES,
  calculateTicketStats,
  calculatePercentages,
  buildMonthlySeries,
  buildPriorityMatrix,
  buildResolutionDelays,
  formatDelay,
};
