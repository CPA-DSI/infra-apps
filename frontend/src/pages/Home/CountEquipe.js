// frontend/src/pages/Home/CountEquipe.js
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Chart from 'react-apexcharts';
import DataTable from 'react-data-table-component';
import FilterComponent from './FilterComponent';
import { fetchCountEquipe } from '../../services/api';
import { getChartTheme, darkTitleStyle } from '../../styles/chartTheme';
import { tableStyles } from '../../styles/dataTableTheme';
import './CountEquipe.css';

const TOP_N = 10;

const normalize = (value) => (value || '').toString().toLowerCase();

const NON_RENSEIGNE = 'Non renseigné';

/** Total de PC par local, du plus au moins équipé ; « Non renseigné » en dernier. */
export const totauxParLocal = (rows) => {
  const totaux = new Map();
  (rows || []).forEach((row) => {
    const local = row.nom_local || NON_RENSEIGNE;
    totaux.set(local, (totaux.get(local) || 0) + (Number(row.nombre_equipe) || 0));
  });
  return [...totaux.entries()]
    .map(([local, total]) => ({ local, total }))
    .filter(({ total }) => total > 0)
    .sort((a, b) => (a.local === NON_RENSEIGNE) - (b.local === NON_RENSEIGNE)
      || b.total - a.total
      || a.local.localeCompare(b.local, 'fr'));
};

// Thème partagé des tableaux, adapté au fond sombre du dashboard
const equipeTableStyles = tableStyles({
  headRow: {
    style: {
      backgroundColor: 'var(--dash-surface)',
      minHeight: '44px',
      borderBottom: '2px solid var(--dash-border)',
      boxShadow: 'none',
    },
  },
  headCells: {
    style: {
      backgroundColor: 'var(--dash-surface)',
      color: 'var(--dash-text-sub)',
      borderBottom: 'none',
    },
  },
  rows: {
    style: {
      fontSize: '13px',
      color: 'var(--dash-text)',
      minHeight: '42px',
      backgroundColor: 'transparent',
      borderBottom: '1px solid var(--dash-border)',
    },
    highlightOnHoverStyle: {
      backgroundColor: 'rgba(139, 92, 246, 0.12)',
      color: 'var(--dash-text)',
      cursor: 'default',
    },
  },
  pagination: {
    style: { backgroundColor: 'transparent', color: 'var(--dash-text-sub)' },
  },
  noData: {
    style: { backgroundColor: 'transparent', color: 'var(--dash-text-sub)' },
  },
});

const CountEquipe = () => {
  const t = useMemo(getChartTheme, []);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filterText, setFilterText] = useState('');

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchCountEquipe();
      const list = Array.isArray(data) ? data : [];
      // L'API renvoie nombre_equipe en string (sérialisation du BigInt de COUNT(*)
      // côté backend) : on le convertit une seule fois ici pour que les additions
      // et le tri numérique fonctionnent correctement en aval.
      setRows(list.map((row, idx) => ({ ...row, _id: idx, nombre_equipe: Number(row.nombre_equipe) || 0 })));
    } catch (err) {
      console.error('Erreur lors du chargement de CountEquipe:', err);
      setError(err.message || 'Erreur lors du chargement des équipes');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    loadData();
  };

  // Filtrage par nom d'équipe ou de local
  const filteredRows = useMemo(() => {
    const term = normalize(filterText);
    if (!term) return rows;
    return rows.filter(
      (row) => normalize(row.equipe).includes(term) || normalize(row.nom_local).includes(term)
    );
  }, [rows, filterText]);

  // Une équipe peut apparaître dans plusieurs locaux : on agrège son total
  const equipeAggregates = useMemo(() => {
    const totals = new Map();
    filteredRows.forEach((row) => {
      const key = row.equipe || 'Non renseigné';
      totals.set(key, (totals.get(key) || 0) + (row.nombre_equipe || 0));
    });
    return [...totals.entries()]
      .map(([equipe, total]) => ({ equipe, total }))
      .sort((a, b) => b.total - a.total);
  }, [filteredRows]);

  const totalEquipements = useMemo(
    () => filteredRows.reduce((sum, row) => sum + (row.nombre_equipe || 0), 0),
    [filteredRows]
  );

  const nombreLocaux = useMemo(
    () => new Set(filteredRows.map((row) => row.nom_local || NON_RENSEIGNE)).size,
    [filteredRows]
  );

  const parLocal = useMemo(() => totauxParLocal(filteredRows), [filteredRows]);

  const topEquipe = equipeAggregates[0];

  // Top équipes pour le graphique, le reste regroupé dans "Autres"
  const chartData = useMemo(() => {
    const top = equipeAggregates.slice(0, TOP_N);
    const reste = equipeAggregates.slice(TOP_N);
    const resteSum = reste.reduce((sum, item) => sum + item.total, 0);

    const categories = top.map((item) => item.equipe);
    const data = top.map((item) => item.total);

    if (resteSum > 0) {
      categories.push(`Autres (${reste.length} équipes)`);
      data.push(resteSum);
    }

    // ApexCharts empile les barres horizontales du bas vers le haut
    return { categories: categories.reverse(), data: data.reverse() };
  }, [equipeAggregates]);

  const chartOptions = useMemo(() => ({
    chart: {
      type: 'bar',
      background: 'transparent',
      toolbar: { show: true, tools: { download: true, zoom: false, pan: false } },
      animations: { enabled: true, easing: 'easeinout', speed: 800 },
    },
    title: {
      text: equipeAggregates.length > TOP_N
        ? `👥 Top ${TOP_N} équipes par nombre d'ordinateurs`
        : "👥 Équipes par nombre d'ordinateurs",
      align: 'center',
      style: { ...darkTitleStyle(t), fontSize: '15px' },
    },
    plotOptions: {
      bar: { horizontal: true, borderRadius: 6, barHeight: '65%', dataLabels: { position: 'top' } },
    },
    xaxis: { categories: chartData.categories, labels: { style: { colors: t.textSub } } },
    yaxis: { labels: { style: { colors: t.textSub, fontSize: '12px' } } },
    dataLabels: {
      enabled: true,
      offsetX: 24,
      style: { colors: [t.text], fontSize: '11px' },
    },
    colors: [t.secondary],
    grid: { borderColor: t.grid, strokeDashArray: 5 },
    tooltip: {
      theme: 'dark',
      y: {
        formatter: (val) =>
          `${val} ordinateur(s)${totalEquipements ? ` (${((val / totalEquipements) * 100).toFixed(1)}%)` : ''}`,
      },
    },
  }), [t, chartData, equipeAggregates.length, totalEquipements]);

  const chartSeries = useMemo(
    () => [{ name: "Nombre d'ordinateurs", data: chartData.data }],
    [chartData]
  );

  const tableColumns = useMemo(() => [
    { name: 'Équipe', selector: (row) => row.equipe || 'Non renseigné', sortable: true, grow: 2 },
    { name: 'Local', selector: (row) => row.nom_local || 'Non renseigné', sortable: true, grow: 2 },
    { name: 'Ordinateurs', selector: (row) => row.nombre_equipe || 0, sortable: true, right: true, grow: 1 },
  ], []);

  if (loading) {
    return (
      <div className="dash-card dash-card--state count-equipe count-equipe-loading">
        <div className="count-equipe-spinner-icon">🔄</div>
        <p>Chargement des équipes...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dash-card dash-card--state count-equipe count-equipe-error">
        <div className="count-equipe-error-icon">⚠️</div>
        <h3>Erreur de chargement</h3>
        <p>{error}</p>
        <button className="count-equipe-retry-btn" onClick={handleRefresh}>🔄 Réessayer</button>
      </div>
    );
  }

  return (
    <div className="dash-card count-equipe">
      <div className="count-equipe-header">
        <div className="count-equipe-header-title">
          <span className="count-equipe-header-icon">👥</span>
          <div>
            <h2>Ordinateurs par équipe</h2>
            <p className="count-equipe-header-subtitle">Répartition des ordinateurs par équipe et par local</p>
          </div>
        </div>
        <button
          className={`count-equipe-refresh-btn ${refreshing ? 'active' : ''}`}
          onClick={handleRefresh}
          disabled={refreshing}
        >
          <span className={refreshing ? 'count-equipe-spin' : ''}>🔄</span>
          <span>{refreshing ? 'Chargement...' : 'Rafraîchir'}</span>
        </button>
      </div>

      <div className="count-equipe-stats">
        <div className="count-equipe-stat-card">
          <div className="count-equipe-stat-value">{equipeAggregates.length}</div>
          <div className="count-equipe-stat-label">Équipes</div>
        </div>
        <div className="count-equipe-stat-card highlight">
          <div className="count-equipe-stat-value">{totalEquipements}</div>
          <div className="count-equipe-stat-label">Ordinateurs total</div>
        </div>
        <div className="count-equipe-stat-card">
          <div className="count-equipe-stat-value">{topEquipe?.equipe || '-'}</div>
          <div className="count-equipe-stat-label">Équipe en tête</div>
          {topEquipe && <div className="count-equipe-stat-percentage">{topEquipe.total} ordinateur(s)</div>}
        </div>
        <div className="count-equipe-stat-card">
          <div className="count-equipe-stat-value">{nombreLocaux}</div>
          <div className="count-equipe-stat-label">Locaux</div>
        </div>
      </div>

      {parLocal.length > 0 && (
        <div className="count-equipe-locaux">
          <span className="count-equipe-locaux-titre">Par local</span>
          <ul className="count-equipe-locaux-liste" aria-label="Ordinateurs par local">
            {parLocal.map(({ local, total }) => (
              <li key={local} className="count-equipe-local">
                <span className="count-equipe-local-nom">{local}</span>
                <span className="count-equipe-local-total">{total} PC</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <FilterComponent
        filterText={filterText}
        onFilter={(e) => setFilterText(e.target.value)}
        onClear={() => setFilterText('')}
      />

      <div className="count-equipe-content">
        <div className="count-equipe-chart-card">
          {chartData.data.length > 0 ? (
            <Chart options={chartOptions} series={chartSeries} type="bar" height={360} />
          ) : (
            <div className="count-equipe-empty-state">Aucune donnée à afficher</div>
          )}
        </div>

        <div className="count-equipe-table-card">
          <DataTable
            keyField="_id"
            columns={tableColumns}
            data={filteredRows}
            pagination
            paginationPerPage={5}
            paginationRowsPerPageOptions={[5, 10, 20]}
            customStyles={equipeTableStyles}
            highlightOnHover
            noDataComponent={<div className="count-equipe-empty-state">Aucune équipe trouvée</div>}
          />
        </div>
      </div>
    </div>
  );
};

export default CountEquipe;
