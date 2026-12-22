// Historique des interventions : sélecteur de période (raccourcis ou plage libre,
// flèches = période précédente / suivante de même durée), indicateurs,
// graphique (clic = zoom sur le jour ou le mois), journal et saisie des interventions.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import Chart from 'react-apexcharts';
import DataTable from 'react-data-table-component';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import {
  FaTools, FaPlus, FaSync, FaFileExcel, FaFileImport, FaChevronLeft, FaChevronRight, FaEdit, FaTrash, FaSearch, FaTicketAlt, FaUserSlash, FaLock, FaTimes,
  FaFileUpload, FaUpload, FaSpinner, FaUsers,
} from 'react-icons/fa';
import PageHeader from '../../components/PageHeader/PageHeader';
import DateRangeFilter from '../../components/DateRangeFilter/DateRangeFilter';
import { getInterventions, deleteIntervention, importInterventions } from '../../services/api';
import { MySwal, swalButtons, notify } from '../../utils/swal';
import { toneClass } from '../../utils/tones';
import { cssVar } from '../../styles/cssVar';
import { tableStyles, paginationOptions } from '../../styles/dataTableTheme';
import InterventionModal from './InterventionModal';
import ImportInterventionsModal from './ImportInterventionsModal';
import { lireLignesImport, lignesAEnvoyer, fusionnerApercu, OPTIONS_LECTURE_IMPORT } from './importInterventions';
import {
  TYPE_CONFIG, INTERVENTION_TYPES, formatDuree, libelleSousType, SOUS_TYPE_NON_PRECISE,
  PRESETS_INTERVENTIONS, plageDepuisUrl, decalerPlage, libellePlage, libellePoint,
  PORTEE_CONFIG, PORTEES, estCollective, libelleCible,
} from './interventionConfig';
import './HistoriqueInterventions.css';

const ORIGINES = { TICKET: 'Ticket', IMPORT: 'Import' };

// Clic sur une barre : un point « jour » ouvre ce jour, un point « mois » ce mois
const ZOOM = { mois: 'month', jour: 'day' };
const TITRE_GRAPHIQUE = { heure: 'heure', jour: 'jour', mois: 'mois' };

const TABLE_STYLES = tableStyles({ rows: { style: { minHeight: '56px' } } });

const TypeChip = ({ type, sousType }) => {
  const chip = <span className={`itv-type ${toneClass(TYPE_CONFIG[type]?.tone)} tone-chip`}>{TYPE_CONFIG[type]?.label || type}</span>;
  const libelle = libelleSousType(type, sousType);
  return libelle ? <span className="itv-type-cell">{chip}<small>{libelle}</small></span> : chip;
};

// Libellé du filtre sous-type venu de l'URL (« Sous-type non précisé » pour NON_PRECISE)
const libelleFiltreSousType = (types, sousType) => (sousType === SOUS_TYPE_NON_PRECISE
  ? 'Sous-type non précisé'
  : types.map(t => libelleSousType(t, sousType)).find(Boolean) || sousType);

const HistoriqueInterventions = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  // Période dans l'URL (?debut=&fin=, ou ?periode=&date= des liens du tableau de
  // bord) : le lien partagé ouvre la même vue
  const debutUrl = searchParams.get('debut');
  const finUrl = searchParams.get('fin');
  const periodeUrl = searchParams.get('periode');
  const dateUrl = searchParams.get('date');
  const range = useMemo(
    () => plageDepuisUrl(new URLSearchParams({ debut: debutUrl || '', fin: finUrl || '', periode: periodeUrl || '', date: dateUrl || '' })),
    [debutUrl, finUrl, periodeUrl, dateUrl],
  );
  const { debut, fin } = range;

  // Filtre type initial depuis l'URL (lien « Répartition par type » du tableau de bord)
  const [types, setTypes] = useState(() => (INTERVENTION_TYPES.includes(searchParams.get('type')) ? [searchParams.get('type')] : []));
  // Filtres technicien / bloquantes initiaux depuis l'URL (liens « Temps passé par
  // technicien » et « Utilisateurs bloqués » du tableau de bord)
  const [technicien, setTechnicien] = useState(() => searchParams.get('technicien') || '');
  const [source, setSource] = useState('');
  const [portee, setPortee] = useState('');
  const [bloque, setBloque] = useState(() => searchParams.get('bloque') === '1');
  // Filtres matériel / bénéficiaire initiaux depuis l'URL (panneau « Récurrences » du tableau de bord)
  const [materiel, setMateriel] = useState(() => searchParams.get('materiel') || '');
  const [beneficiaire, setBeneficiaire] = useState(() => searchParams.get('beneficiaire') || '');
  // Filtre sous-type initial depuis l'URL (panneau « par sous-type » du tableau de bord)
  const [sousType, setSousType] = useState(() => searchParams.get('sous_type') || '');
  const [recherche, setRecherche] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState({ show: false, intervention: null, prefill: null });
  // Import Excel : { nomFichier, lignes (lues dans le navigateur), apercu } ; importing pendant les appels
  const [importEnCours, setImportEnCours] = useState(null);
  const [importing, setImporting] = useState(false);
  const fichierImportRef = useRef(null);
  // Panneau d'import (glisser-déposer) : ouvert / fichier choisi / survol pendant un glisser
  const [showImport, setShowImport] = useState(false);
  const [fichierImport, setFichierImport] = useState(null);
  const [donneesImport, setDonneesImport] = useState(null); // { brutes, affichees } lues dans le fichier
  const [isDragging, setIsDragging] = useState(false);

  const allerA = useCallback((r) => {
    setSearchParams({ debut: r.debut, fin: r.fin }, { replace: true });
  }, [setSearchParams]);

  const charger = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getInterventions({ debut, fin, types, sousType, technicien, source, bloque, materiel, beneficiaire, portee }));
    } catch (err) {
      setError(err.message || 'Impossible de charger les interventions.');
    } finally {
      setLoading(false);
    }
  }, [debut, fin, types, sousType, technicien, source, bloque, materiel, beneficiaire, portee]);

  useEffect(() => { charger(); }, [charger]);

  // Ouverture depuis un ticket ou un matériel : navigate(..., { state: { nouvelleIntervention } })
  useEffect(() => {
    const prefill = location.state?.nouvelleIntervention;
    if (!prefill) return;
    setModal({ show: true, intervention: null, prefill });
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location, navigate]);

  const toggleType = (t) => setTypes(cur => (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]));

  const lignes = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    const liste = data?.interventions || [];
    if (!q) return liste;
    return liste.filter(it => [
      it.description, it.solution, it.nom_technicien, it.ticket?.numeroTicket, it.materiel?.code_pc,
      it.materiel?.utilisateur, it.local?.nom_local, TYPE_CONFIG[it.type]?.label,
      libelleSousType(it.type, it.sous_type), it.localisation, it.equipe, estCollective(it.portee) && PORTEE_CONFIG[it.portee]?.label,
    ].some(v => String(v || '').toLowerCase().includes(q)));
  }, [data, recherche]);

  const stats = data?.stats;

  // Libellé des filtres matériel / bénéficiaire, lu sur les interventions chargées
  const libelleMateriel = useMemo(() => {
    const it = (data?.interventions || []).find(i => String(i.id_materiels) === materiel);
    return it?.materiel?.code_pc || `Matériel n°${materiel}`;
  }, [data, materiel]);
  const libelleBeneficiaire = useMemo(() => {
    const it = (data?.interventions || []).find(i => String(i.id_n_beneficiaire) === beneficiaire && i.materiel?.id_n === i.id_n_beneficiaire);
    return it ? `${beneficiaire} - ${it.materiel.utilisateur}` : `Utilisateur N°${beneficiaire}`;
  }, [data, beneficiaire]);

  const handleSaved = (_saved, { ticketCloture } = {}) => {
    setModal({ show: false, intervention: null, prefill: null });
    notify(ticketCloture ? 'Intervention enregistrée, ticket clôturé.' : 'Intervention enregistrée.');
    charger();
  };

  const handleDelete = useCallback(async (it) => {
    const { isConfirmed } = await MySwal.fire({
      ...swalButtons('danger'),
      icon: 'warning',
      title: 'Supprimer cette intervention ?',
      text: it.description.split('\n')[0],
      showCancelButton: true,
      confirmButtonText: 'Supprimer',
      cancelButtonText: 'Annuler',
    });
    if (!isConfirmed) return;
    try {
      await deleteIntervention(it.id_intervention);
      notify('Intervention supprimée.');
      charger();
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [charger]);

  const fermerPanneauImport = () => {
    setShowImport(false);
    retirerFichierImport();
    setIsDragging(false);
  };

  // Lecture dès le choix du fichier : lignes brutes (envoyées à l'import) et
  // lignes formatées comme dans Excel (dates lisibles) pour l'aperçu
  const choisirFichier = async (fichier) => {
    if (!fichier) return;
    if (!/\.(xlsx|xls|csv)$/i.test(fichier.name)) {
      notify('Format non accepté : choisissez un fichier .xlsx ou .xls.', 'error');
      return;
    }
    try {
      const wb = XLSX.read(await fichier.arrayBuffer(), { type: 'array' });
      const feuille = wb.Sheets[wb.SheetNames[0]];
      const brutes = feuille ? XLSX.utils.sheet_to_json(feuille, OPTIONS_LECTURE_IMPORT) : [];
      const affichees = feuille ? XLSX.utils.sheet_to_json(feuille, { defval: '', raw: false }) : [];
      setFichierImport(fichier);
      setDonneesImport({ brutes, affichees });
    } catch (err) {
      notify(err.message || 'Fichier illisible.', 'error');
    }
  };

  const retirerFichierImport = () => {
    setFichierImport(null);
    setDonneesImport(null);
  };

  const handleFichierSelect = (e) => {
    choisirFichier(e.target.files?.[0]);
    e.target.value = ''; // permet de rechoisir le même fichier après correction
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!importing) choisirFichier(e.dataTransfer.files?.[0]);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!importing) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Ignore la sortie vers un élément enfant de la zone
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  };

  // Import : lecture du fichier, aperçu serveur (rien n'est enregistré), puis fenêtre de confirmation
  const analyserFichierImport = async () => {
    const fichier = fichierImport;
    if (!fichier || !donneesImport) return;
    setImporting(true);
    try {
      const lus = lireLignesImport(donneesImport.brutes);
      if (lus.erreur) {
        notify(lus.erreur, 'error');
        return;
      }
      const aEnvoyer = lignesAEnvoyer(lus.lignes);
      const rapport = aEnvoyer.length ? await importInterventions(aEnvoyer) : null;
      setImportEnCours({ nomFichier: fichier.name, lignes: aEnvoyer, apercu: fusionnerApercu(lus.lignes, rapport) });
    } catch (err) {
      notify(err.message || 'Fichier illisible.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const confirmerImport = async () => {
    setImporting(true);
    try {
      const { importees, doublons, erreurs } = await importInterventions(importEnCours.lignes, { confirmer: true });
      setImportEnCours(null);
      fermerPanneauImport();
      const ignorees = doublons + erreurs;
      notify(`${importees} intervention${importees > 1 ? 's' : ''} importée${importees > 1 ? 's' : ''}${ignorees ? ` (${ignorees} ligne${ignorees > 1 ? 's' : ''} ignorée${ignorees > 1 ? 's' : ''})` : ''}.`);
      charger();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExport = () => {
    const rows = lignes.map(it => ({
      // Identifiant : un réimport du fichier reconnaît les interventions déjà présentes
      ID: it.id_intervention,
      Date: dayjs(it.date_intervention).format('DD/MM/YYYY HH:mm'),
      Type: TYPE_CONFIG[it.type]?.label || it.type,
      'Sous-type': libelleSousType(it.type, it.sous_type) || '',
      Description: it.description,
      Solution: it.solution || '',
      'Durée (hh:mm)': it.duree_minutes == null ? '' : formatDuree(it.duree_minutes),
      Technicien: it.nom_technicien || '',
      // Portée, Localisation et Équipe : relues par l'import (intervention collective)
      Portée: PORTEE_CONFIG[it.portee]?.label || PORTEE_CONFIG.POSTE.label,
      Localisation: it.localisation || '',
      Équipe: it.equipe || '',
      'PC concernés': estCollective(it.portee) ? it.nb_postes : '',
      Matériel: it.materiel?.code_pc || '',
      // Bénéficiaire « id - nom » (nom connu s'il est l'utilisateur du poste) : relu par l'import
      Utilisateur: it.id_n_beneficiaire == null ? ''
        : it.materiel?.id_n === it.id_n_beneficiaire && it.materiel?.utilisateur
          ? `${it.id_n_beneficiaire} - ${it.materiel.utilisateur}` : `N°${it.id_n_beneficiaire}`,
      Local: it.local?.nom_local || '',
      Ticket: it.ticket?.numeroTicket || '',
      'Clôture du ticket': it.cloture_ticket ? 'Oui' : '',
      Origine: ORIGINES[it.source] || 'Saisie',
      'Utilisateur bloqué': it.utilisateur_bloque ? 'Oui' : 'Non',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    // Une largeur par colonne, dans l'ordre de rows
    ws['!cols'] = [6, 17, 14, 26, 60, 50, 11, 24, 12, 14, 18, 12, 18, 16, 14, 18, 10, 9, 10].map(wch => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Interventions');
    const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([buffer], { type: 'application/octet-stream' }), `interventions_${debut === fin ? debut : `${debut}_${fin}`}.xlsx`);
  };

  // Découpage du graphique renvoyé par l'API (heure, jour ou mois)
  const decoupage = data?.decoupage || 'jour';

  const chart = useMemo(() => {
    const serie = stats?.serie || [];
    const primary = cssVar('--color-primary');
    const bornes = { debut, fin };
    return {
      series: [{ name: 'Interventions', data: serie.map(p => p.total) }],
      options: {
        chart: {
          type: 'bar', toolbar: { show: false }, fontFamily: 'inherit', foreColor: cssVar('--color-text-sub'),
          events: {
            dataPointSelection: (_e, _ctx, { dataPointIndex }) => {
              const point = serie[dataPointIndex];
              if (!point?.date || !ZOOM[decoupage]) return;
              const d = dayjs(point.date);
              allerA({ debut: d.startOf(ZOOM[decoupage]).format('YYYY-MM-DD'), fin: d.endOf(ZOOM[decoupage]).format('YYYY-MM-DD') });
            },
          },
        },
        colors: [primary],
        plotOptions: { bar: { borderRadius: 4, columnWidth: decoupage === 'mois' && serie.length <= 12 ? '50%' : '70%' } },
        dataLabels: { enabled: false },
        xaxis: {
          categories: serie.map(p => libellePoint(decoupage, p, bornes)),
          tickAmount: decoupage === 'jour' && serie.length > 12 ? 10 : undefined,
          labels: { rotate: 0, hideOverlappingLabels: true },
        },
        yaxis: { labels: { formatter: v => Math.round(v) }, forceNiceScale: true, min: 0 },
        grid: { borderColor: cssVar('--color-border-light'), strokeDashArray: 4 },
        tooltip: {
          y: { formatter: (v, { dataPointIndex }) => `${v} · ${formatDuree(serie[dataPointIndex]?.duree)}` },
        },
        states: { hover: { filter: { type: 'darken', value: 0.85 } } },
      },
    };
  }, [stats, decoupage, debut, fin, allerA]);

  const maxTech = Math.max(1, ...(stats?.par_technicien || []).map(t => t.duree));

  const columns = useMemo(() => [
    {
      name: 'Date', sortable: true, width: '130px',
      selector: r => r.date_intervention,
      cell: r => (
        <span className="itv-date">
          <strong>{dayjs(r.date_intervention).format('DD/MM/YYYY')}</strong>
          <small>{dayjs(r.date_intervention).format('HH:mm')}</small>
        </span>
      ),
    },
    {
      name: 'Type', sortable: true, width: '190px',
      selector: r => `${TYPE_CONFIG[r.type]?.label || r.type} ${libelleSousType(r.type, r.sous_type) || ''}`,
      cell: r => <TypeChip type={r.type} sousType={r.sous_type} />,
    },
    {
      name: 'Description', grow: 3, wrap: true,
      selector: r => r.description,
      cell: r => (
        <span className="itv-desc">
          {(r.ticket || r.utilisateur_bloque) && (
            <span className="itv-desc-tags">
              {r.ticket && <span className="itv-ticket"><FaTicketAlt aria-hidden="true" /> {r.ticket.numeroTicket}</span>}
              {r.cloture_ticket && r.ticket && <span className="itv-cloture"><FaLock aria-hidden="true" /> Clôture</span>}
              {r.utilisateur_bloque && <span className="itv-bloque"><FaUserSlash aria-hidden="true" /> Utilisateur bloqué</span>}
            </span>
          )}
          <span className="itv-desc-text">{r.description}</span>
          {r.solution && <span className="itv-solution"><strong>Solution :</strong> {r.solution}</span>}
        </span>
      ),
    },
    {
      name: 'Matériel', grow: 1.4, sortable: true,
      selector: r => (estCollective(r.portee) ? libelleCible(r) : r.materiel?.code_pc || ''),
      cell: r => (estCollective(r.portee) ? (
        <span className="itv-mat">
          <strong className="itv-portee-cible"><FaUsers aria-hidden="true" /> {PORTEE_CONFIG[r.portee].label} · {libelleCible(r)}</strong>
          <small>{r.nb_postes} PC concerné{r.nb_postes > 1 ? 's' : ''}</small>
        </span>
      ) : r.materiel ? (
        <span className="itv-mat"><strong>{r.materiel.code_pc || 'Sans code'}</strong><small>{r.materiel.utilisateur}{r.local ? ` · ${r.local.nom_local}` : ''}</small></span>
      ) : <span className="itv-muted">{r.local?.nom_local || '—'}</span>),
    },
    { name: 'Technicien', grow: 1.2, sortable: true, selector: r => r.nom_technicien || '', cell: r => r.nom_technicien || '—' },
    { name: 'Durée', sortable: true, width: '95px', right: true, selector: r => r.duree_minutes ?? -1, cell: r => (r.duree_minutes == null ? '—' : formatDuree(r.duree_minutes)) },
    {
      name: '', width: '96px', right: true,
      cell: r => (r.modifiable ? (
        <span className="itv-actions">
          <button type="button" className="itv-icon-btn" title="Modifier" aria-label="Modifier" onClick={() => setModal({ show: true, intervention: r, prefill: null })}><FaEdit /></button>
          {!(r.cloture_ticket && r.ticket) && (
            <button type="button" className="itv-icon-btn itv-icon-btn--danger" title="Supprimer" aria-label="Supprimer" onClick={() => handleDelete(r)}><FaTrash /></button>
          )}
        </span>
      ) : null),
    },
  ], [handleDelete]);

  return (
    <div className="container-fluid py-2 px-2 page-interventions">
      <PageHeader
        icon={<FaTools />}
        title="Historique des interventions"
        subtitle="Tickets clôturés et interventions saisies par le service informatique"
        actions={
          <>
            <button type="button" className="btn-refresh" onClick={charger} title="Rafraîchir" aria-label="Rafraîchir"><FaSync aria-hidden="true" /></button>
            <button type="button" className="btn-pill btn-pill-primary" onClick={() => setModal({ show: true, intervention: null, prefill: null })}>
              <FaPlus size={15} aria-hidden="true" /> Nouvelle intervention
            </button>
            <button type="button" className="btn-pill btn-pill-success" disabled={importing}
              onClick={() => (showImport ? fermerPanneauImport() : setShowImport(true))}
              aria-expanded={showImport} title="Importer un fichier Excel au format de l'export">
              <FaFileImport size={15} aria-hidden="true" /> Importer
            </button>
            <button type="button" className="btn-pill btn-pill-warning" onClick={handleExport} disabled={!lignes.length}>
              <FaFileExcel size={15} aria-hidden="true" /> Exporter
            </button>
          </>
        }
      />

      {showImport && (
        <section className="itv-import-section" aria-label="Importer des interventions">
          <div className="itv-import-head">
            <h2 className="itv-import-title">
              <FaFileImport className="itv-import-accent" aria-hidden="true" />
              Importer des interventions
            </h2>
            <button type="button" className="btn-icon" onClick={fermerPanneauImport} disabled={importing} aria-label="Fermer l'import">
              <FaTimes aria-hidden="true" />
            </button>
          </div>

          <div
            className={`itv-import-drop-zone ${isDragging ? 'dragover' : ''} ${fichierImport ? 'has-file' : ''}`}
            onDragEnter={handleDragOver} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
            onClick={() => { if (!fichierImport && !importing) fichierImportRef.current?.click(); }}
            onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !fichierImport && !importing) { e.preventDefault(); fichierImportRef.current?.click(); } }}
            role={fichierImport ? undefined : 'button'} tabIndex={fichierImport ? undefined : 0}
          >
            <input ref={fichierImportRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={handleFichierSelect}
              aria-label="Fichier d'interventions à importer" disabled={importing} />
            {fichierImport ? (
              <div className="itv-import-file">
                <FaFileExcel className="itv-import-icon itv-import-icon--excel" aria-hidden="true" />
                <div className="itv-import-file-info">
                  <div className="itv-import-text">{fichierImport.name}</div>
                  <div className="itv-import-filesize">{(fichierImport.size / 1024).toFixed(1)} Ko</div>
                </div>
                <button type="button" className="btn-icon btn-icon--danger" onClick={(e) => { e.stopPropagation(); retirerFichierImport(); }}
                  disabled={importing} aria-label="Retirer le fichier">
                  <FaTimes aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <FaFileUpload className="itv-import-icon" aria-hidden="true" />
                <div className="itv-import-text">Glissez-déposez votre fichier Excel ici</div>
                <div className="itv-import-subtext">ou cliquez pour parcourir</div>
                <div className="itv-import-formats">Formats acceptés : .xlsx, .xls</div>
              </>
            )}
          </div>

          {donneesImport && (
            <div className="itv-import-preview">
              <h3 className="itv-import-preview-title">
                <FaSearch className="itv-import-accent" aria-hidden="true" />
                Aperçu des données ({donneesImport.affichees.length} ligne{donneesImport.affichees.length > 1 ? 's' : ''})
              </h3>
              {donneesImport.affichees.length > 0 ? (
                <>
                  <div className="itv-import-preview-wrap">
                    <table className="itv-import-preview-table">
                      <thead>
                        <tr>{Object.keys(donneesImport.affichees[0]).map(col => <th key={col} scope="col">{col}</th>)}</tr>
                      </thead>
                      <tbody>
                        {donneesImport.affichees.slice(0, 5).map((row, i) => (
                          <tr key={i}>
                            {Object.keys(donneesImport.affichees[0]).map(col => (
                              <td key={col} title={String(row[col] ?? '')}>{String(row[col] ?? '')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <small className="itv-import-preview-note">Aperçu des 5 premières lignes</small>
                </>
              ) : (
                <small className="itv-import-preview-note">Le fichier ne contient aucune ligne.</small>
              )}
            </div>
          )}

          <div className="itv-import-actions">
            <button type="button" className="btn btn-outline-secondary rounded-pill px-4" onClick={fermerPanneauImport} disabled={importing}>
              Annuler
            </button>
            <button type="button" className="btn-pill btn-pill-success" onClick={analyserFichierImport} disabled={!fichierImport || importing}>
              {importing && !importEnCours
                ? <><FaSpinner className="itv-spin" aria-hidden="true" /> Lecture...</>
                : <><FaUpload aria-hidden="true" /> Importer</>}
            </button>
          </div>
        </section>
      )}

      <div className="itv-toolbar">
        <div className="itv-nav">
          <button type="button" onClick={() => allerA(decalerPlage(range, -1))} aria-label="Période précédente"><FaChevronLeft /></button>
          <DateRangeFilter
            value={range}
            onChange={allerA}
            presets={PRESETS_INTERVENTIONS}
            allowEmpty={false}
            formatLabel={libellePlage}
            styleClass="itv-periode"
          />
          <button type="button" onClick={() => allerA(decalerPlage(range, 1))} aria-label="Période suivante"><FaChevronRight /></button>
        </div>
      </div>

      <div className="itv-toolbar itv-toolbar--filters">
        {INTERVENTION_TYPES.map(t => (
          <button key={t} type="button" aria-pressed={types.includes(t)}
            className={`itv-chip ${types.includes(t) ? `is-active ${toneClass(TYPE_CONFIG[t].tone)}` : ''}`}
            onClick={() => toggleType(t)}>
            {TYPE_CONFIG[t].label}
          </button>
        ))}
        <span className="itv-sep" aria-hidden="true" />
        <select className="itv-select" value={technicien} onChange={(e) => setTechnicien(e.target.value)} aria-label="Technicien">
          <option value="">Tous les techniciens</option>
          <option value="moi">Mes interventions</option>
          {/* Technicien choisi depuis le tableau de bord : option ajoutée pour l'afficher */}
          {technicien && technicien !== 'moi' && (
            <option value={technicien}>
              {stats?.par_technicien?.find(t => String(t.id_technicien) === technicien)?.nom || `Technicien n° ${technicien}`}
            </option>
          )}
        </select>
        <select className="itv-select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Origine">
          <option value="">Toutes origines</option>
          <option value="TICKET">Depuis un ticket</option>
          <option value="MANUELLE">Saisies</option>
          <option value="IMPORT">Importées</option>
        </select>
        <select className="itv-select" value={portee} onChange={(e) => setPortee(e.target.value)} aria-label="Portée">
          <option value="">Toutes portées</option>
          {PORTEES.map(p => <option key={p} value={p}>{PORTEE_CONFIG[p].label}</option>)}
        </select>
        <button type="button" aria-pressed={bloque} className={`itv-chip ${bloque ? 'is-active tone--danger' : ''}`} onClick={() => setBloque(b => !b)}>
          <FaUserSlash aria-hidden="true" /> Utilisateur bloqué
        </button>
        {sousType && (
          <button type="button" className="itv-chip is-active" aria-label={`Retirer le filtre ${libelleFiltreSousType(types, sousType)}`} onClick={() => setSousType('')}>
            {libelleFiltreSousType(types, sousType)} <FaTimes aria-hidden="true" />
          </button>
        )}
        {materiel && (
          <button type="button" className="itv-chip is-active" aria-label={`Retirer le filtre ${libelleMateriel}`} onClick={() => setMateriel('')}>
            {libelleMateriel} <FaTimes aria-hidden="true" />
          </button>
        )}
        {beneficiaire && (
          <button type="button" className="itv-chip is-active" aria-label={`Retirer le filtre ${libelleBeneficiaire}`} onClick={() => setBeneficiaire('')}>
            {libelleBeneficiaire} <FaTimes aria-hidden="true" />
          </button>
        )}
        {(types.length > 0 || sousType || technicien || source || portee || bloque || materiel || beneficiaire) && (
          <button type="button" className="itv-link" onClick={() => { setTypes([]); setSousType(''); setTechnicien(''); setSource(''); setPortee(''); setBloque(false); setMateriel(''); setBeneficiaire(''); }}>Réinitialiser</button>
        )}
      </div>

      {error && <div className="itv-error" role="alert">{error}</div>}

      <div className="itv-kpis">
        <div className="itv-kpi"><span>Interventions</span><strong>{stats?.total ?? '—'}</strong></div>
        <div className="itv-kpi"><span>Temps passé</span><strong>{stats ? formatDuree(stats.duree_totale) : '—'}</strong></div>
        <div className="itv-kpi"><span>Matériels concernés</span><strong>{stats?.materiels_concernes ?? '—'}</strong></div>
        <div className="itv-kpi"><span>Issues de tickets</span><strong>{stats?.depuis_tickets ?? '—'}</strong></div>
        <div className="itv-kpi"><span>Interventions bloquantes</span><strong>{stats?.interventions_bloquantes ?? '—'}</strong></div>
      </div>

      <div className="itv-grid">
        <section className="itv-card">
          <h2 className="itv-card-title">
            Interventions par {TITRE_GRAPHIQUE[decoupage]}
          </h2>
          <Chart type="bar" height={260} series={chart.series} options={chart.options} />
          {ZOOM[decoupage] && <p className="itv-hint">Cliquez sur une barre pour voir le {decoupage === 'mois' ? 'mois' : 'jour'} en détail.</p>}
        </section>

        <section className="itv-card">
          <h2 className="itv-card-title">Temps par technicien</h2>
          {stats?.par_technicien?.length ? (
            <ul className="itv-bars">
              {stats.par_technicien.map(t => (
                <li key={t.id_technicien ?? 'aucun'}>
                  <div className="itv-bars-head"><span>{t.nom}</span><span className="itv-num">{formatDuree(t.duree)} · {t.total}</span></div>
                  <div className="itv-bars-track"><div style={{ width: `${(t.duree / maxTech) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="itv-muted">Aucune intervention sur la période.</p>}
          <h2 className="itv-card-title itv-card-title--sub">Par type</h2>
          <div className="itv-types">
            {INTERVENTION_TYPES.filter(t => stats?.par_type?.[t]).map(t => (
              <span key={t} className={`itv-type ${toneClass(TYPE_CONFIG[t].tone)} tone-chip`}>{TYPE_CONFIG[t].label} · {stats.par_type[t]}</span>
            ))}
          </div>
        </section>
      </div>

      <section className="itv-card">
        <div className="itv-journal-head">
          <h2 className="itv-card-title itv-card-title--periode">Journal · {libellePlage(range)}</h2>
          <label className="itv-search">
            <FaSearch aria-hidden="true" />
            <input type="search" placeholder="Rechercher..." value={recherche} onChange={(e) => setRecherche(e.target.value)} aria-label="Rechercher dans le journal" />
          </label>
        </div>
        <DataTable
          columns={columns}
          data={lignes}
          pagination
          paginationPerPage={20}
          paginationComponentOptions={paginationOptions}
          progressPending={loading && !data}
          customStyles={TABLE_STYLES}
          highlightOnHover
          responsive
          persistTableHead
          noDataComponent={<p className="itv-muted py-4">Aucune intervention pour cette période et ces filtres.</p>}
        />
      </section>

      <InterventionModal
        show={modal.show}
        intervention={modal.intervention}
        prefill={modal.prefill}
        onClose={() => setModal({ show: false, intervention: null, prefill: null })}
        onSaved={handleSaved}
      />

      <ImportInterventionsModal
        apercu={importEnCours?.apercu}
        nomFichier={importEnCours?.nomFichier}
        importing={importing}
        onClose={() => setImportEnCours(null)}
        onConfirm={confirmerImport}
      />
    </div>
  );
};

export default HistoriqueInterventions;
