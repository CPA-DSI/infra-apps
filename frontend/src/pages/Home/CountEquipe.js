// frontend/src/pages/Home/CountEquipe.js
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Chart from 'react-apexcharts';
import DataTable from 'react-data-table-component';
import { FaUsers, FaSyncAlt, FaExclamationTriangle, FaInfoCircle, FaArrowLeft } from 'react-icons/fa';
import FilterComponent from './FilterComponent';
import { fetchCountEquipe, fetchAllMateriels } from '../../services/api';
import { getChartTheme, darkTitleStyle } from '../../styles/chartTheme';
import { tableStyles } from '../../styles/dataTableTheme';
import './CountEquipe.css';

const TOP_N = 10;

const normalize = (value) => (value || '').toString().toLowerCase();

const NON_RENSEIGNE = 'Non renseigné';

/** L'« équipe » Stock regroupe les PC non affectés : ce n'est pas une équipe. */
export const estStock = (equipe) => normalize(equipe).trim() === 'stock';

/** Pôle d'une équipe : la partie avant « / » (« OPTIQUE / Sata » → « OPTIQUE »). */
export const poleDe = (equipe) => {
  const nom = (equipe || NON_RENSEIGNE).toString();
  return nom.split('/')[0].trim() || nom;
};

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

/** Total de PC par clé (équipe ou pôle), du plus grand au plus petit. */
const agreger = (rows, cle) => {
  const totaux = new Map();
  rows.forEach((row) => {
    const k = cle(row);
    totaux.set(k, (totaux.get(k) || 0) + (row.nombre_equipe || 0));
  });
  return [...totaux.entries()]
    .map(([nom, total]) => ({ nom, total }))
    .sort((a, b) => b.total - a.total || a.nom.localeCompare(b.nom, 'fr'));
};

const nomEquipe = (row) => row.equipe || NON_RENSEIGNE;

/** Nom de l'équipe dans son service : la partie après « / » (« OPTIQUE / Sata » → « Sata »). */
const sousEquipe = (equipe) => equipe.split('/').slice(1).join('/').trim() || equipe;

// --- Liste des PC de la barre ou de la ligne cliquée -------------------------
// L'API count-equipe remplace une équipe vide par « Non assignée » et un local
// absent par « Lieu inconnu » ; la liste des PC dit « Non assigné » pour le local.
const EQUIPE_VIDE = 'Non assignée';
const LOCAL_INCONNU = 'Lieu inconnu';
const cleDe = (equipe, local) => `${equipe}\u0000${local}`;
const localDuPc = (pc) => (pc.nom_local && pc.nom_local !== 'Non assigné' ? pc.nom_local : LOCAL_INCONNU);

/** La ligne du tableau (équipe + local) fait-elle partie de la sélection ? */
export const dansLaSelection = (row, selection) => {
  if (!selection) return false;
  const stock = estStock(row.equipe);
  switch (selection.type) {
    case 'stock': return stock;
    case 'ligne': return row.equipe === selection.equipe && row.nom_local === selection.local;
    case 'equipe': return !stock && nomEquipe(row) === selection.nom;
    case 'pole': return !stock && poleDe(row.equipe) === selection.nom;
    case 'autres': return !stock && selection.noms.includes(selection.mode === 'pole' ? poleDe(row.equipe) : nomEquipe(row));
    default: return false;
  }
};

/**
 * PC de la sélection : postes réels dont le couple équipe + local appartient aux
 * lignes affichées (recherche et local choisi compris) qui forment la sélection,
 * triés par code PC. Ainsi la liste suit les mêmes filtres que les barres.
 */
export const pcsDeLaSelection = (materiels, rows, selection) => {
  const cles = new Set((rows || []).filter((row) => dansLaSelection(row, selection)).map((row) => cleDe(row.equipe, row.nom_local)));
  return (materiels || [])
    .filter((pc) => !pc.est_vide && cles.has(cleDe(pc.equipe || EQUIPE_VIDE, localDuPc(pc))))
    .sort((a, b) => (a.code_pc || '').localeCompare(b.code_pc || '', 'fr', { numeric: true }));
};

/** Locaux des PC listés, du plus au moins fourni. */
const locauxDesPcs = (pcs) => {
  const totaux = new Map();
  pcs.forEach((pc) => totaux.set(localDuPc(pc), (totaux.get(localDuPc(pc)) || 0) + 1));
  return [...totaux.entries()].map(([local, n]) => ({ local, n }))
    .sort((a, b) => b.n - a.n || a.local.localeCompare(b.local, 'fr'));
};

const titreSelection = (selection) => (selection.type === 'ligne' ? `${selection.equipe} · ${selection.local}` : selection.titre);

// Remplace le classement dans la carte de droite (même principe que Dashboard Marques)
const PanneauPcs = ({ selection, pcs, chargement, erreur, onRetour, onReessayer }) => {
  const [local, setLocal] = useState(null);
  const locaux = useMemo(() => locauxDesPcs(pcs || []), [pcs]);
  const localActif = local && locaux.some((l) => l.local === local) ? local : null;
  const visibles = localActif ? (pcs || []).filter((pc) => localDuPc(pc) === localActif) : (pcs || []);
  const plusieursEquipes = new Set(visibles.map((pc) => pc.equipe)).size > 1;
  const titre = titreSelection(selection);

  return (
    <section className="count-equipe-pcs" aria-label={`PC de ${titre}`}>
      <div className="count-equipe-pcs-entete">
        <button type="button" className="count-equipe-pcs-retour" onClick={onRetour}>
          <FaArrowLeft aria-hidden="true" /> Retour au classement
        </button>
        <h3 className="count-equipe-pcs-titre">{titre} · {pcs ? `${pcs.length} PC` : '…'}</h3>
      </div>

      {erreur ? (
        <div className="count-equipe-pcs-etat">
          <p>⚠️ {erreur}</p>
          <button type="button" className="count-equipe-retry-btn" onClick={onReessayer}>
            <FaSyncAlt aria-hidden="true" /> Réessayer
          </button>
        </div>
      ) : chargement || !pcs ? (
        <p className="count-equipe-pcs-etat">Chargement des PC…</p>
      ) : pcs.length === 0 ? (
        <p className="count-equipe-pcs-etat">Aucun PC trouvé.</p>
      ) : (
        <>
          {locaux.length > 1 && (
            <div className="count-equipe-pcs-filtres" role="group" aria-label="Filtrer par local">
              <button type="button" className={`count-equipe-local ${!localActif ? 'active' : ''}`} aria-pressed={!localActif} onClick={() => setLocal(null)}>
                Tous · {pcs.length}
              </button>
              {locaux.map((l) => (
                <button
                  key={l.local}
                  type="button"
                  className={`count-equipe-local ${localActif === l.local ? 'active' : ''}`}
                  aria-pressed={localActif === l.local}
                  onClick={() => setLocal(localActif === l.local ? null : l.local)}
                >
                  {l.local} · {l.n}
                </button>
              ))}
            </div>
          )}
          <div className="count-equipe-pcs-cadre">
            <table className="count-equipe-pcs-tableau">
              <thead>
                <tr>
                  <th scope="col">Code PC</th>
                  <th scope="col">Utilisateur</th>
                  {plusieursEquipes && <th scope="col">Équipe</th>}
                  <th scope="col">Marque</th>
                  <th scope="col">Local</th>
                  <th scope="col">État</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((pc) => (
                  <tr key={pc.id_materiels}>
                    <td>{pc.code_pc || '—'}</td>
                    <td>{pc.utilisateur || '—'}</td>
                    {plusieursEquipes && <td>{pc.equipe || EQUIPE_VIDE}</td>}
                    <td>{pc.nom_marque || '—'}</td>
                    <td>{localDuPc(pc)}</td>
                    <td>{pc.etat_pc || 'Non défini'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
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
      cursor: 'pointer',
    },
  },
  pagination: {
    style: { backgroundColor: 'transparent', color: 'var(--dash-text-sub)' },
  },
  noData: {
    style: { backgroundColor: 'transparent', color: 'var(--dash-text-sub)' },
  },
});

// Le nom d'équipe est un bouton : la ligne s'ouvre aussi au clavier
const colonnesTableau = (ouvrirLigne) => [
  {
    id: 'equipe', name: 'Équipe', selector: (row) => row.equipe || NON_RENSEIGNE, sortable: true, grow: 2, wrap: true,
    cell: (row) => (
      <button
        type="button"
        className="count-equipe-ligne-btn"
        onClick={(e) => { e.stopPropagation(); ouvrirLigne(row); }}
        title="Voir les PC de cette équipe dans ce local"
      >
        {row.equipe || NON_RENSEIGNE}
      </button>
    ),
  },
  { id: 'local', name: 'Local', selector: (row) => row.nom_local || NON_RENSEIGNE, sortable: true, grow: 2, wrap: true },
  { id: 'nombre', name: 'Ordinateurs', selector: (row) => row.nombre_equipe || 0, sortable: true, right: true, grow: 1 },
];

const CountEquipe = () => {
  const t = useMemo(getChartTheme, []);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [localChoisi, setLocalChoisi] = useState(null);   // null = tous les locaux
  const [regroupement, setRegroupement] = useState('equipe'); // 'equipe' | 'pole'

  // Barre ou ligne cliquée, et PC du parc chargés au premier clic
  const [selection, setSelection] = useState(null);
  const [materiels, setMateriels] = useState(null);
  const [chargementPcs, setChargementPcs] = useState(false);
  const [erreurPcs, setErreurPcs] = useState(null);

  const chargerPcs = useCallback(async () => {
    setChargementPcs(true);
    setErreurPcs(null);
    try {
      setMateriels((await fetchAllMateriels()) || []);
    } catch (err) {
      console.error('Erreur chargement des PC par équipe:', err);
      setErreurPcs(err.message || 'Erreur lors du chargement des PC');
    } finally {
      setChargementPcs(false);
    }
  }, []);

  // Recliquer sur la même barre ou ligne remet le classement
  const choisir = useCallback((sel) => {
    setSelection((actuelle) => (actuelle && actuelle.id === sel.id ? null : sel));
  }, []);

  useEffect(() => {
    if (selection && !materiels && !chargementPcs && !erreurPcs) chargerPcs();
  }, [selection, materiels, chargementPcs, erreurPcs, chargerPcs]);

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
    // PC déjà chargés : relus pour rester d'accord avec les nombres
    if (materiels || erreurPcs) chargerPcs();
  };

  // Recherche par nom d'équipe ou de local
  const rowsRecherche = useMemo(() => {
    const term = normalize(filterText);
    if (!term) return rows;
    return rows.filter(
      (row) => normalize(row.equipe).includes(term) || normalize(row.nom_local).includes(term)
    );
  }, [rows, filterText]);

  // Totaux par local : suivent la recherche, pas le local choisi (sinon les autres boutons tomberaient à 0)
  const parLocal = useMemo(() => totauxParLocal(rowsRecherche), [rowsRecherche]);

  // Un local choisi qui n'a plus de PC (recherche) n'est plus appliqué
  const localActif = localChoisi && parLocal.some(({ local }) => local === localChoisi) ? localChoisi : null;

  const filteredRows = useMemo(
    () => (localActif ? rowsRecherche.filter((row) => (row.nom_local || NON_RENSEIGNE) === localActif) : rowsRecherche),
    [rowsRecherche, localActif]
  );

  const rowsEquipes = useMemo(() => filteredRows.filter((row) => !estStock(row.equipe)), [filteredRows]);

  const totalEquipements = useMemo(
    () => filteredRows.reduce((sum, row) => sum + (row.nombre_equipe || 0), 0),
    [filteredRows]
  );
  const totalAffectes = useMemo(
    () => rowsEquipes.reduce((sum, row) => sum + (row.nombre_equipe || 0), 0),
    [rowsEquipes]
  );
  const totalStock = totalEquipements - totalAffectes;

  const equipes = useMemo(() => agreger(rowsEquipes, nomEquipe), [rowsEquipes]);
  const poles = useMemo(() => agreger(rowsEquipes, (row) => poleDe(row.equipe)), [rowsEquipes]);

  // Service (pôle) le mieux équipé, avec le détail de ses équipes
  const topPole = useMemo(() => {
    const pole = poles[0];
    if (!pole) return null;
    const sesEquipes = equipes.filter((e) => poleDe(e.nom) === pole.nom);
    return { ...pole, equipes: sesEquipes };
  }, [poles, equipes]);

  // Exemple tiré des données pour expliquer le regroupement : « OPTIQUE = Sata + Mirado »
  const exempleService = useMemo(() => {
    for (const pole of poles) {
      const sesEquipes = equipes.filter((e) => poleDe(e.nom) === pole.nom);
      if (sesEquipes.length >= 2) {
        const noms = sesEquipes.slice(0, 3).map((e) => sousEquipe(e.nom));
        return `${pole.nom} = ${noms.join(' + ')}${sesEquipes.length > 3 ? ' + …' : ''}`;
      }
    }
    return null;
  }, [poles, equipes]);

  const partDe = useCallback(
    (n) => (totalEquipements > 0 ? Math.round((n / totalEquipements) * 100) : 0),
    [totalEquipements]
  );

  // Barres : les N premiers (équipes ou pôles), « Autres », puis le Stock à part
  const chartData = useMemo(() => {
    const groupes = regroupement === 'pole' ? poles : equipes;
    const top = groupes.slice(0, TOP_N);
    const reste = groupes.slice(TOP_N);
    const resteSum = reste.reduce((sum, item) => sum + item.total, 0);
    const motGroupe = regroupement === 'pole' ? 'services' : 'équipes';

    const barres = top.map((item) => ({
      nom: item.nom, total: item.total, couleur: t.secondary,
      selection: { id: `${regroupement}:${item.nom}`, type: regroupement, nom: item.nom, titre: item.nom },
    }));
    if (resteSum > 0) {
      const nom = `${reste.length} autres ${motGroupe}`;
      barres.push({
        nom, total: resteSum, couleur: t.textSub,
        selection: { id: `autres:${regroupement}`, type: 'autres', mode: regroupement, noms: reste.map((r) => r.nom), titre: nom },
      });
    }
    if (totalStock > 0) {
      barres.push({ nom: 'Stock (non affecté)', total: totalStock, couleur: t.success, selection: { id: 'stock', type: 'stock', titre: 'Stock (non affecté)' } });
    }

    return {
      barres,
      categories: barres.map((b) => b.nom),
      data: barres.map((b) => b.total),
      colors: barres.map((b) => b.couleur),
      titre: groupes.length > TOP_N ? `Top ${TOP_N} ${motGroupe} par nombre d'ordinateurs` : `Ordinateurs par ${regroupement === 'pole' ? 'service' : 'équipe'}`,
    };
  }, [regroupement, poles, equipes, totalStock, t]);

  const chartOptions = useMemo(() => ({
    chart: {
      type: 'bar',
      background: 'transparent',
      toolbar: { show: true, tools: { download: true, zoom: false, pan: false } },
      animations: { enabled: true, easing: 'easeinout', speed: 800 },
      events: {
        dataPointSelection: (event, ctx, { dataPointIndex }) => {
          const barre = chartData.barres[dataPointIndex];
          if (barre) choisir(barre.selection);
        },
      },
    },
    // La barre choisie est signalée par la carte de droite, pas par un assombrissement qui resterait
    states: { active: { filter: { type: 'none' } } },
    title: {
      text: chartData.titre,
      align: 'left',
      style: { ...darkTitleStyle(t), fontSize: '15px' },
    },
    plotOptions: {
      // distributed : une couleur par barre (Autres en gris, Stock en vert)
      bar: { horizontal: true, distributed: true, borderRadius: 4, barHeight: '65%', dataLabels: { position: 'top' } },
    },
    colors: chartData.colors,
    legend: { show: false },
    xaxis: { categories: chartData.categories, labels: { style: { colors: t.textSub } } },
    yaxis: { labels: { maxWidth: 200, style: { colors: t.text, fontSize: '12px' } } },
    dataLabels: {
      enabled: true,
      offsetX: 36,
      formatter: (val) => `${val} · ${partDe(val)} %`,
      style: { colors: [t.text], fontSize: '11px' },
    },
    grid: { borderColor: t.grid, strokeDashArray: 5 },
    tooltip: {
      theme: 'dark',
      y: { formatter: (val) => `${val} ordinateur(s) (${partDe(val)} %)` },
    },
  }), [t, chartData, partDe, choisir]);

  const ouvrirLigne = useCallback((row) => {
    choisir({ id: `ligne:${cleDe(row.equipe, row.nom_local)}`, type: 'ligne', equipe: row.equipe, local: row.nom_local });
  }, [choisir]);
  const tableColumns = useMemo(() => colonnesTableau(ouvrirLigne), [ouvrirLigne]);

  const pcs = useMemo(
    () => (selection && materiels ? pcsDeLaSelection(materiels, filteredRows, selection) : null),
    [selection, materiels, filteredRows]
  );

  const changerRegroupement = (valeur) => {
    setRegroupement(valeur);
    // Une barre de l'autre regroupement n'existe plus ; une ligne du tableau reste valable
    setSelection((sel) => (sel && sel.type !== 'ligne' && sel.type !== 'stock' ? null : sel));
  };

  const chartSeries = useMemo(
    () => [{ name: "Nombre d'ordinateurs", data: chartData.data }],
    [chartData]
  );
  const chartHeight = Math.max(260, chartData.data.length * 34 + 90);

  if (loading) {
    return (
      <div className="dash-card dash-card--state count-equipe count-equipe-loading">
        <FaSyncAlt className="count-equipe-spinner-icon" aria-hidden="true" />
        <p>Chargement des équipes...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dash-card dash-card--state count-equipe count-equipe-error">
        <FaExclamationTriangle className="count-equipe-error-icon" aria-hidden="true" />
        <h3>Erreur de chargement</h3>
        <p>{error}</p>
        <button className="count-equipe-retry-btn" onClick={handleRefresh}>
          <FaSyncAlt aria-hidden="true" /> Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="dash-card count-equipe">
      <div className="count-equipe-header">
        <div className="count-equipe-header-title">
          <span className="count-equipe-header-icon" aria-hidden="true"><FaUsers /></span>
          <div>
            <h2>Ordinateurs par équipe</h2>
            <p className="count-equipe-header-subtitle">Qui a combien de PC, et combien en reste-t-il en stock</p>
          </div>
        </div>
        <button
          className={`count-equipe-refresh-btn ${refreshing ? 'active' : ''}`}
          onClick={handleRefresh}
          disabled={refreshing}
        >
          <FaSyncAlt className={refreshing ? 'count-equipe-spin' : ''} aria-hidden="true" />
          <span>{refreshing ? 'Chargement...' : 'Rafraîchir'}</span>
        </button>
      </div>

      <div className="count-equipe-stats">
        <div className="count-equipe-stat-card">
          <span className="count-equipe-stat-label">Ordinateurs</span>
          <span className="count-equipe-stat-value">{totalEquipements}</span>
          {parLocal.length > 1 && !localActif && (
            <div className="count-equipe-stat-bar" aria-hidden="true">
              {parLocal.map(({ local, total }, i) => (
                <div key={local} style={{ flex: total, background: i === 0 ? t.secondary : t.warning }} />
              ))}
            </div>
          )}
          <span className="count-equipe-stat-note">
            {(localActif ? parLocal.filter(({ local }) => local === localActif) : parLocal)
              .map(({ local, total }) => `${total} ${local}`).join(' · ')}
          </span>
        </div>

        <div className="count-equipe-stat-card">
          <span className="count-equipe-stat-label">Disponibles en stock</span>
          <span className="count-equipe-stat-value count-equipe-stat-value--stock">{totalStock}</span>
          <span className="count-equipe-stat-note">
            {totalStock > 0 ? 'PC non affectés, prêts à être attribués' : 'Aucun PC en stock'}
          </span>
        </div>

        <div className="count-equipe-stat-card">
          <span className="count-equipe-stat-label">Service le mieux équipé</span>
          <span className="count-equipe-stat-value">
            {topPole ? topPole.nom : '-'}
            {topPole && <small className="count-equipe-stat-unit"> {topPole.total} PC</small>}
          </span>
          {topPole && (
            <span className="count-equipe-stat-note">
              {topPole.equipes.length} équipe{topPole.equipes.length > 1 ? 's' : ''}
              {topPole.equipes.length > 1 && ` : ${topPole.equipes
                .map((e) => `${sousEquipe(e.nom)} ${e.total}`).join(' · ')}`}
            </span>
          )}
        </div>

        <div className="count-equipe-stat-card">
          <span className="count-equipe-stat-label">Équipes</span>
          <span className="count-equipe-stat-value">{equipes.length}</span>
          <span className="count-equipe-stat-note">hors Stock · {totalAffectes} PC affectés</span>
        </div>
      </div>

      {parLocal.length > 0 && (
        <div className="count-equipe-locaux">
          <span className="count-equipe-locaux-titre" id="count-equipe-locaux-titre">Local</span>
          <button
            type="button"
            className={`count-equipe-local ${!localActif ? 'active' : ''}`}
            aria-pressed={!localActif}
            onClick={() => setLocalChoisi(null)}
          >
            Tous
          </button>
          <ul className="count-equipe-locaux-liste" aria-label="Ordinateurs par local">
            {parLocal.map(({ local, total }) => (
              <li key={local}>
                <button
                  type="button"
                  className={`count-equipe-local ${localActif === local ? 'active' : ''}`}
                  aria-pressed={localActif === local}
                  onClick={() => setLocalChoisi(localActif === local ? null : local)}
                >
                  <span className="count-equipe-local-nom">{local}</span>
                  <span className="count-equipe-local-total">{total} PC</span>
                </button>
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
          <div className="count-equipe-regroupement" role="group" aria-label="Regrouper par">
            <button
              type="button"
              className={regroupement === 'equipe' ? 'active' : ''}
              aria-pressed={regroupement === 'equipe'}
              onClick={() => changerRegroupement('equipe')}
            >
              Par équipe
            </button>
            <button
              type="button"
              className={regroupement === 'pole' ? 'active' : ''}
              aria-pressed={regroupement === 'pole'}
              onClick={() => changerRegroupement('pole')}
            >
              Par service
            </button>
          </div>
          <p className="count-equipe-aide" aria-live="polite">
            <FaInfoCircle className="count-equipe-aide-icone" aria-hidden="true" />
            {regroupement === 'pole' ? (
              <span>
                <strong>Chaque barre = un service</strong>, toutes ses équipes additionnées
                {exempleService && <> (ex. <strong>{exempleService}</strong>)</>}.
                {' '}Le service est le début du nom d'équipe, avant le « / ».
              </span>
            ) : (
              <span>
                <strong>Chaque barre = une équipe</strong>, telle qu'elle est saisie dans l'inventaire.
                {' '}Cliquez sur « Par service » pour additionner les équipes d'un même service.
              </span>
            )}
          </p>
          {chartData.data.length > 0 && (
            <div className="count-equipe-choix">
              <span>Cliquez sur une barre ou une ligne du tableau pour voir ses PC</span>
              <label className="count-equipe-choix-label">
                ou choisissez
                <select
                  className="count-equipe-choix-select"
                  value={selection && selection.type !== 'ligne' ? selection.id : ''}
                  onChange={(e) => {
                    const barre = chartData.barres.find((b) => b.selection.id === e.target.value);
                    setSelection(barre ? barre.selection : null);
                  }}
                >
                  <option value="">Une barre…</option>
                  {chartData.barres.map((b) => (
                    <option key={b.selection.id} value={b.selection.id}>{b.nom} ({b.total})</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {chartData.data.length > 0 ? (
            <Chart key={regroupement} options={chartOptions} series={chartSeries} type="bar" height={chartHeight} />
          ) : (
            <div className="count-equipe-empty-state">Aucune donnée à afficher</div>
          )}
        </div>

        <div className={`count-equipe-table-card${selection ? ' has-pcs' : ''}`}>
          {selection ? (
            <PanneauPcs
              key={selection.id}
              selection={selection}
              pcs={pcs}
              chargement={chargementPcs}
              erreur={erreurPcs}
              onRetour={() => setSelection(null)}
              onReessayer={chargerPcs}
            />
          ) : (
          <DataTable
            keyField="_id"
            columns={tableColumns}
            data={filteredRows}
            defaultSortFieldId="nombre"
            defaultSortAsc={false}
            pagination
            paginationPerPage={10}
            paginationRowsPerPageOptions={[10, 20, 50]}
            customStyles={equipeTableStyles}
            highlightOnHover
            pointerOnHover
            onRowClicked={ouvrirLigne}
            noDataComponent={<div className="count-equipe-empty-state">Aucune équipe trouvée</div>}
          />
          )}
        </div>
      </div>
    </div>
  );
};

export default CountEquipe;
