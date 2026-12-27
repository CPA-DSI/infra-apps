import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Chart from 'react-apexcharts';
import { FaDesktop, FaRedo, FaChartPie, FaChartBar, FaTrophy, FaExclamationTriangle, FaTimes } from 'react-icons/fa';
import { fetchEcranStats } from '../../services/api';
import { getEcranTheme, ecranChartConfig, ecranLabels } from './DashboardEcranTheme';
import './DashboardEcran.css';
const labels = ecranLabels.fr;

// Statuts affichés dans les barres empilées (les écrans réformés sont exclus par l'API)
const STATUTS = ['AFFECTE', 'EN_STOCK', 'EN_REPARATION'];
const BARRES_PAR_DEFAUT = 10;   // marques visibles avant « Voir toutes les marques »
const MARQUES_ANNEAU = 6;       // marques détaillées dans l'anneau, le reste devient « Autres »
const FONT = "'Inter Variable', system-ui, sans-serif";

// Regroupe les lignes de l'API (une par écran) par marque, triées par nombre décroissant
const grouperParMarque = (rows) => {
    const parMarque = {};
    rows.forEach(({ ecran, statut }) => {
        if (!ecran) return;
        const m = parMarque[ecran] || (parMarque[ecran] = { name: ecran, total: 0, AFFECTE: 0, EN_STOCK: 0, EN_REPARATION: 0 });
        // Statut inconnu : compté comme affecté, valeur par défaut du schéma
        m[STATUTS.includes(statut) ? statut : 'AFFECTE'] += 1;
        m.total += 1;
    });
    return Object.values(parMarque).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'fr'));
};

// Statut d'un écran ; inconnu = affecté, valeur par défaut du schéma
const statutDe = (statut) => (STATUTS.includes(statut) ? statut : 'AFFECTE');

/** Écrans d'une ligne du graphique (une marque, ou « N autres ») triés par code, filtrés par statut sauf 'TOUS'. */
export const ecransDeLaLigne = (rows, ligne, statut = 'TOUS') => {
    const noms = new Set(ligne?.noms || []);
    return (rows || [])
        .filter(r => noms.has(r.ecran) && (statut === 'TOUS' || statutDe(r.statut) === statut))
        .sort((a, b) => (a.code_ecran || '').localeCompare(b.code_ecran || '', 'fr', { numeric: true }));
};

// Panneau à droite du graphique : les écrans de la ligne cliquée (même principe que Dashboard Marques)
const PanneauEcrans = ({ ligne, rows, statut, onStatut, onFermer }) => {
    const tous = ecransDeLaLigne(rows, ligne);
    const ecrans = statut === 'TOUS' ? tous : tous.filter(r => statutDe(r.statut) === statut);
    const filtres = [
        { cle: 'TOUS', label: 'Tous', n: tous.length },
        ...STATUTS.map(s => ({ cle: s, label: labels.statuts[s], n: tous.filter(r => statutDe(r.statut) === s).length })),
    ];
    return (
        <section className="ecran-panneau" aria-label={`Écrans de ${ligne.name}`}>
            <div className="ecran-panneau-entete">
                <h4 className="ecran-panneau-titre">{ligne.name} · {tous.length} écran{tous.length > 1 ? 's' : ''}</h4>
                <button type="button" className="ecran-fermer" onClick={onFermer} aria-label="Fermer la liste des écrans">
                    <FaTimes aria-hidden="true" />
                </button>
            </div>
            <div className="ecran-filtres" role="group" aria-label="Filtrer par statut">
                {filtres.map(f => (
                    <button
                        key={f.cle}
                        type="button"
                        className={`ecran-filtre ecran-filtre--${f.cle.toLowerCase()}${statut === f.cle ? ' is-actif' : ''}`}
                        onClick={() => onStatut(f.cle)}
                        aria-pressed={statut === f.cle}
                    >
                        {f.label} · {f.n}
                    </button>
                ))}
            </div>
            {ecrans.length === 0 ? (
                <p className="ecran-panneau-vide">Aucun écran avec ce statut.</p>
            ) : (
                <div className="ecran-tableau-cadre">
                    <table className="ecran-tableau">
                        <thead>
                            <tr>
                                <th scope="col">Code écran</th>
                                {ligne.noms.length > 1 && <th scope="col">Marque</th>}
                                <th scope="col">Statut</th>
                                <th scope="col">PC lié</th>
                                <th scope="col">Utilisateur</th>
                                <th scope="col">Équipe</th>
                                <th scope="col">Local</th>
                            </tr>
                        </thead>
                        <tbody>
                            {ecrans.map(e => (
                                <tr key={e.id_ecran ?? e.code_ecran}>
                                    <td>{e.code_ecran || '—'}</td>
                                    {ligne.noms.length > 1 && <td>{e.ecran}</td>}
                                    <td>
                                        <span className={`ecran-statut ecran-statut--${statutDe(e.statut).toLowerCase()}`}>
                                            {labels.statuts[statutDe(e.statut)]}
                                        </span>
                                    </td>
                                    <td>{e.code_pc || '—'}</td>
                                    <td>{e.utilisateur || '—'}</td>
                                    <td>{e.equipe || '—'}</td>
                                    <td>{e.nom_local || '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
};

// « +5 devant HP », ou égalité quand l'écart est de 0 à 2 écrans
const ecartAvecSecond = (premier, second) => {
    const ecart = premier.total - second.total;
    if (ecart === 0) return `${labels.tieWith} ${second.name}`;
    if (ecart <= 2) return `${labels.nearTieWith} ${second.name} (+${ecart})`;
    return `+${ecart} ${labels.ahead} ${second.name}`;
};

// Seuils (part des 3 premières marques) du verdict « Standardisation du parc »
const SEUIL_HOMOGENE = 75;
const SEUIL_ASSEZ_HOMOGENE = 50;

// « DELL, LENOVO et PROLINK »
const listeNoms = (noms) => (noms.length < 2 ? noms.join('') : `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`);

// Phrase lisible sans connaître le calcul
const phraseStandardisation = ({ top3, partTop3, total, uniqueBrands }) => {
    const noms = listeNoms(top3.map(m => m.name));
    const debut = `${total} écrans répartis sur ${uniqueBrands} marques.`;
    if (uniqueBrands <= 3) return `${debut} ${noms} couvrent tout le parc.`;
    const verbe = partTop3 < SEUIL_ASSEZ_HOMOGENE ? 'ne couvrent que' : 'couvrent';
    return `${debut} Les 3 principales (${noms}) ${verbe} ${partTop3} % du parc.`;
};

const petitesMarquesTexte = (n) => (n > 1 ? `${n} ${labels.smallBrands}` : labels.oneSmallBrand);

const EcranChart = () => {
    const ecranTheme = useMemo(getEcranTheme, []);
    const statutColors = useMemo(() => [ecranTheme.primary, ecranTheme.success, ecranTheme.warning], [ecranTheme]);
    const [marques, setMarques] = useState([]);
    const [rows, setRows] = useState([]);
    // Ligne du graphique choisie (par son nom) et filtre de statut du panneau
    const [choix, setChoix] = useState(null);
    const [filtreStatut, setFiltreStatut] = useState('TOUS');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [hoveredBrand, setHoveredBrand] = useState(null);
    const [chartType, setChartType] = useState('bar');
    const [toutesMarques, setToutesMarques] = useState(false);
    const [animated, setAnimated] = useState(false);

    const fetchData = useCallback(async () => {
        try {
            const data = await fetchEcranStats();
            setRows(data || []);
            setMarques(grouperParMarque(data || []));
            setLoading(false);
            setAnimated(true);
        } catch (err) {
            console.error("Erreur lors de la récupération des données:", err);
            setError(err.message || "Erreur de chargement des écrans");
            setLoading(false);
        }
    }, []);

    const handleRetry = useCallback(() => {
        setLoading(true);
        setError(null);
        fetchData();
    }, [fetchData]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const stats = useMemo(() => {
        if (marques.length === 0) return null;

        const total = marques.reduce((s, m) => s + m.total, 0);
        const partDe = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
        const top3 = marques.slice(0, 3).map(m => ({ ...m, part: partDe(m.total) }));
        const parStatut = STATUTS.reduce((acc, s) => ({ ...acc, [s]: marques.reduce((n, m) => n + m[s], 0) }), {});

        return {
            total,
            dominant: top3[0],
            second: top3[1] || null,
            top3,
            partTop3: partDe(top3.reduce((s, m) => s + m.total, 0)),
            petitesMarques: marques.filter(m => m.total <= 2).length,
            uniqueBrands: marques.length,
            parStatut,
            partDe,
        };
    }, [marques]);

    // Un clic sur la ligne déjà ouverte referme le panneau, comme dans Dashboard Marques
    const choisir = useCallback((nom) => {
        setChoix(c => (c === nom ? null : nom));
        setFiltreStatut('TOUS');
    }, []);

    // Barres empilées : les N premières marques, le reste regroupé sur une ligne « Autres »
    const barChart = useMemo(() => {
        const visibles = (toutesMarques ? marques : marques.slice(0, BARRES_PAR_DEFAUT)).map(m => ({ ...m, noms: [m.name] }));
        const reste = toutesMarques ? [] : marques.slice(BARRES_PAR_DEFAUT);
        const lignes = reste.length > 0
            ? [...visibles, STATUTS.reduce(
                (acc, s) => ({ ...acc, [s]: reste.reduce((n, m) => n + m[s], 0) }),
                { name: `${reste.length} autres`, total: reste.reduce((n, m) => n + m.total, 0), noms: reste.map(m => m.name) }
            )]
            : visibles;

        return {
            lignes,
            height: Math.max(220, lignes.length * 34 + 70),
            series: STATUTS.map(s => ({ name: labels.statuts[s], data: lignes.map(l => l[s]) })),
            options: {
                chart: {
                    type: 'bar', stacked: true, fontFamily: FONT, toolbar: { show: false }, zoom: { enabled: false },
                    animations: { enabled: true, easing: 'easeinout', speed: 600 },
                    events: {
                        dataPointSelection: (event, ctx, { dataPointIndex }) => {
                            const ligne = lignes[dataPointIndex];
                            if (ligne) choisir(ligne.name);
                        },
                    },
                },
                // La ligne choisie est signalée par le panneau, pas par un assombrissement qui resterait après fermeture
                states: { active: { filter: { type: 'none' } } },
                plotOptions: {
                    bar: {
                        horizontal: true, barHeight: '62%', borderRadius: 3, borderRadiusApplication: 'end', borderRadiusWhenStacked: 'last',
                        dataLabels: {
                            total: { enabled: true, offsetX: 6, style: { color: ecranTheme.text, fontSize: '12px', fontWeight: 700 } },
                        },
                    },
                },
                colors: statutColors,
                dataLabels: { enabled: false },
                xaxis: {
                    categories: lignes.map(l => l.name),
                    labels: { style: { colors: ecranTheme.textSub, fontSize: '11px' } },
                    axisBorder: { show: false },
                    axisTicks: { show: false },
                },
                yaxis: {
                    labels: { maxWidth: 140, style: { colors: ecranTheme.text, fontSize: '12px', fontWeight: 600 } },
                },
                grid: {
                    borderColor: ecranTheme.border,
                    strokeDashArray: ecranChartConfig.line.grid.strokeDashArray,
                    xaxis: { lines: { show: true } },
                    yaxis: { lines: { show: false } },
                },
                legend: {
                    show: true, position: 'top', horizontalAlign: 'left',
                    labels: { colors: ecranTheme.textSub }, markers: { size: 6 },
                },
                tooltip: { theme: 'dark', shared: true, intersect: false, y: { formatter: (val) => `${val} unités` } },
            },
            nbAutres: marques.length - visibles.length,
        };
    }, [marques, toutesMarques, ecranTheme, statutColors, choisir]);

    // « Voir toutes les marques » peut faire disparaître la ligne « N autres » choisie
    const ligneChoisie = barChart.lignes.find(l => l.name === choix) || null;

    // Anneau : top 6 + « Autres »
    const donutItems = useMemo(() => {
        if (!stats) return [];
        const top = marques.slice(0, MARQUES_ANNEAU).map((m, i) => ({
            name: m.name, value: m.total, color: ecranTheme.colors[i % ecranTheme.colors.length],
        }));
        const reste = marques.slice(MARQUES_ANNEAU);
        if (reste.length > 0) {
            top.push({
                name: `${reste.length} autres`, value: reste.reduce((n, m) => n + m.total, 0), color: ecranTheme.border, autres: true,
            });
        }
        return top.map(it => ({ ...it, percentage: stats.partDe(it.value) }));
    }, [marques, stats, ecranTheme]);

    const donutChart = useMemo(() => ({
        series: donutItems.map(it => it.value),
        options: {
            chart: { type: 'donut', fontFamily: FONT, animations: { enabled: true, easing: 'easeinout', speed: 800 } },
            colors: donutItems.map(it => it.color),
            labels: donutItems.map(it => it.name),
            dataLabels: {
                enabled: true,
                formatter: (val) => `${Math.round(val)}%`,
                style: { fontSize: '11px', colors: [ecranTheme.text] },
                dropShadow: { enabled: false },
            },
            plotOptions: {
                pie: {
                    donut: {
                        size: ecranChartConfig.pie.donut.size,
                        labels: {
                            show: true,
                            name: { show: true, color: ecranTheme.textSub, fontSize: '12px' },
                            value: { show: true, color: ecranTheme.textMain, fontSize: '14px', fontWeight: 700, formatter: (val) => `${val}` },
                            total: {
                                show: true, label: labels.total, color: ecranTheme.textSub,
                                formatter: (w) => w.globals.seriesTotals.reduce((a, b) => a + b, 0),
                            },
                        },
                    },
                },
            },
            tooltip: { theme: 'dark', y: { formatter: (val) => `${val} unités` } },
            legend: { show: false },
            stroke: { width: ecranChartConfig.pie.stroke.width, colors: [ecranTheme.bg] },
        },
    }), [donutItems, ecranTheme]);

    // Verdict de standardisation selon la part des 3 premières marques
    const niveau = !stats ? null
        : stats.partTop3 >= SEUIL_HOMOGENE ? { label: labels.levelHigh, color: ecranTheme.success }
        : stats.partTop3 >= SEUIL_ASSEZ_HOMOGENE ? { label: labels.levelMid, color: ecranTheme.primary }
        : { label: labels.levelLow, color: ecranTheme.warning };

    if (loading) return (
        <div className="dash-card dash-card--state ecran-container" role="status" aria-live="polite">
            <div className="ecran-loading">
                <div className="ecran-loading-spinner" aria-hidden="true"></div>
                <span className="ecran-loading-text">{labels.loading}</span>
            </div>
        </div>
    );

    if (error) return (
        <div className="dash-card dash-card--state ecran-container ecran-error" role="alert">
            <div className="ecran-error-content">
                <FaExclamationTriangle size={32} className="ecran-error-icon" aria-hidden="true" />
                <h4>{labels.error}</h4>
                <p>{error}</p>
                <button className="ecran-retry-btn" onClick={handleRetry} aria-label={labels.retry} >
                    <FaRedo aria-hidden="true" /> {labels.retry}
                </button>
            </div>
        </div>
    );

    return (
        <div className={`dash-card ecran-container ${animated ? 'ecran-animated' : ''}`}>
            <header className="ecran-header">
                <div className="ecran-header-left">
                    <div className="ecran-icon-box" aria-hidden="true">
                        <FaDesktop size={22} />
                    </div>
                    <div>
                        <h3 className="ecran-title">{labels.title}</h3>
                        <span className="ecran-subtitle">{labels.subtitle}</span>
                    </div>
                </div>
                <div className="ecran-header-right">
                    <div className="ecran-chart-toggle" role="group" aria-label="Type de graphique" >
                        <button
                            className={`ecran-toggle-btn ${chartType === 'bar' ? 'active' : ''}`}
                            onClick={() => setChartType('bar')}
                            aria-pressed={chartType === 'bar'}
                            title={labels.barChart}
                        >
                            <FaChartBar size={14} aria-hidden="true" />
                        </button>
                        <button
                            className={`ecran-toggle-btn ${chartType === 'donut' ? 'active' : ''}`}
                            onClick={() => setChartType('donut')}
                            aria-pressed={chartType === 'donut'}
                            title={labels.donutChart}
                        >
                            <FaChartPie size={14} aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </header>

            {stats && (
                <section className="ecran-stats-grid" aria-label="Statistiques" >
                    <article className="ecran-stat-card">
                        <div className="ecran-stat-head">
                            <div className="ecran-stat-icon" style={{ background: `${ecranTheme.primary}20` }} aria-hidden="true">
                                <FaTrophy size={16} color={ecranTheme.primary} />
                            </div>
                            <span className="ecran-stat-label">{labels.dominantBrand}</span>
                        </div>
                        <div className="ecran-stat-row">
                            <span className="ecran-stat-value">{stats.dominant.name}</span>
                            <span className="ecran-stat-aside"><strong>{stats.dominant.total}</strong> {labels.screens}</span>
                        </div>
                        <div className="ecran-stat-bar" aria-hidden="true">
                            <div className="ecran-stat-bar-fill" style={{ width: `${stats.dominant.part}%`, background: ecranTheme.primary }} />
                        </div>
                        <span className="ecran-stat-note">
                            {stats.dominant.part} % {labels.ofFleet}
                            {stats.second && ` · ${ecartAvecSecond(stats.dominant, stats.second)}`}
                        </span>
                    </article>

                    <article className="ecran-stat-card">
                        <div className="ecran-stat-head">
                            <div className="ecran-stat-icon" style={{ background: `${ecranTheme.success}20` }} aria-hidden="true">
                                <FaDesktop size={16} color={ecranTheme.success} />
                            </div>
                            <span className="ecran-stat-label">{labels.totalScreens}</span>
                        </div>
                        <div className="ecran-stat-row ecran-stat-row--start">
                            <span className="ecran-stat-value">{stats.total}</span>
                            <span className="ecran-stat-aside">{labels.screens}</span>
                        </div>
                        <div className="ecran-stat-bar ecran-stat-bar--stacked" aria-hidden="true">
                            {STATUTS.map((s, i) => stats.parStatut[s] > 0 && (
                                <div key={s} style={{ width: `${(stats.parStatut[s] / stats.total) * 100}%`, background: statutColors[i] }} />
                            ))}
                        </div>
                        <span className="ecran-stat-note">
                            {STATUTS.map(s => `${stats.parStatut[s]} ${labels.statutsNote[s]}`).join(' · ')}
                        </span>
                    </article>

                    <article className="ecran-stat-card">
                        <div className="ecran-stat-head">
                            <div className="ecran-stat-icon" style={{ background: `${ecranTheme.warning}20` }} aria-hidden="true">
                                <FaChartPie size={16} color={ecranTheme.warning} />
                            </div>
                            <span className="ecran-stat-label">{labels.concentration}</span>
                        </div>
                        <div className="ecran-stat-row ecran-stat-row--start">
                            <span className="ecran-stat-value" style={{ color: niveau.color }}>{niveau.label}</span>
                        </div>
                        <div className="ecran-stat-bar" aria-hidden="true">
                            <div className="ecran-stat-bar-fill" style={{ width: `${stats.partTop3}%`, background: niveau.color }} />
                        </div>
                        <p className="ecran-stat-text">{phraseStandardisation(stats)}</p>
                        {stats.petitesMarques > 0 && (
                            <span className="ecran-stat-note">
                                {labels.advice} {petitesMarquesTexte(stats.petitesMarques)}
                            </span>
                        )}
                    </article>
                </section>
            )}

            {chartType === 'bar' ? (
                <div className={`ecran-corps${ligneChoisie ? ' has-panneau' : ''}`}>
                    <div className="ecran-corps-graphique">
                        <div className="ecran-choix">
                            <span className="ecran-astuce">Cliquez sur une barre pour voir ses écrans</span>
                            <label className="ecran-choix-label">
                                ou choisissez
                                <select
                                    className="ecran-choix-select"
                                    value={ligneChoisie ? ligneChoisie.name : ''}
                                    onChange={(e) => { setChoix(e.target.value || null); setFiltreStatut('TOUS'); }}
                                >
                                    <option value="">Une marque…</option>
                                    {barChart.lignes.map(l => (
                                        <option key={l.name} value={l.name}>{l.name} ({l.total})</option>
                                    ))}
                                </select>
                            </label>
                        </div>
                        <div
                            className="ecran-chart-wrapper ecran-chart-wrapper--cliquable"
                            role="img"
                            aria-label={`Graphique en barres des écrans par marque et par statut`}
                        >
                            <Chart
                                key={toutesMarques ? 'toutes' : 'top'}
                                options={barChart.options}
                                series={barChart.series}
                                type="bar"
                                height={barChart.height}
                            />
                        </div>
                        {marques.length > BARRES_PAR_DEFAUT && (
                            <button type="button" className="ecran-more-btn" onClick={() => setToutesMarques(v => !v)}>
                                {toutesMarques ? labels.showTop : `${labels.showAll} (${marques.length})`}
                            </button>
                        )}
                    </div>
                    {ligneChoisie && (
                        <PanneauEcrans
                            ligne={ligneChoisie}
                            rows={rows}
                            statut={filtreStatut}
                            onStatut={setFiltreStatut}
                            onFermer={() => setChoix(null)}
                        />
                    )}
                </div>
            ) : (
                <div className="ecran-donut-layout">
                    <div
                        className="ecran-chart-wrapper ecran-chart-wrapper--donut"
                        role="img"
                        aria-label={`Graphique en anneau des ${MARQUES_ANNEAU} premières marques d'écrans`}
                    >
                        <Chart
                            options={donutChart.options}
                            series={donutChart.series}
                            type="donut"
                            height={ecranChartConfig.line.height}
                        />
                    </div>

                    <nav className="ecran-legend ecran-legend--donut" aria-label="Légende des marques" >
                        {donutItems.map((item) => {
                            const isHovered = hoveredBrand === item.name;
                            return (
                                <div
                                    key={item.name}
                                    className="ecran-legend-item"
                                    style={{
                                        background: isHovered ? `${item.color}25` : undefined,
                                        borderColor: isHovered ? item.color : undefined,
                                    }}
                                    onMouseEnter={() => setHoveredBrand(item.name)}
                                    onMouseLeave={() => setHoveredBrand(null)}
                                    role="listitem"
                                    tabIndex={0}
                                    aria-label={`${item.name}: ${item.value} unités (${item.percentage}%)`}
                                >
                                    <div className="ecran-legend-color" style={{ backgroundColor: item.color }} aria-hidden="true" />
                                    <div className="ecran-legend-content">
                                        <div className="ecran-legend-name">{item.name}</div>
                                        <div className="ecran-legend-percentage">{item.percentage}%</div>
                                    </div>
                                    <div
                                        className="ecran-legend-value"
                                        style={{ color: item.autres ? ecranTheme.textSub : item.color }}
                                        aria-hidden="true"
                                    >
                                        {item.value}
                                    </div>
                                </div>
                            );
                        })}
                    </nav>
                </div>
            )}
        </div>
    );
};

export default EcranChart;
