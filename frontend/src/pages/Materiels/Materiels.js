// src/pages/Materiels/Materiels.js
// --- Importations React et Bibliothèques ---
import React, { useEffect, useState, useMemo, useCallback } from 'react';
import DataTable from 'react-data-table-component';
import { MySwal, swalButtons } from '../../utils/swal';
import { useAuth } from '../../contexts/AuthContext';
import { hasPermission, canViewAllMateriels, PERMISSIONS } from '../../config/api';
import { apiClient } from '../../services/api';
import { Button, Form, InputGroup, Spinner, Card, Alert, Tabs, Tab } from 'react-bootstrap';
import { FaEye, FaEdit, FaTrash, FaFileExcel, FaSearch, FaSync, FaTimes, FaDesktop, FaFileImport, FaPlus, FaFileUpload, FaHistory, FaInbox, FaUsers, FaMapMarkerAlt, FaCalendarAlt, FaUserCircle, FaBatteryFull, FaTags, FaTrashRestore, FaWindows, FaQrcode } from 'react-icons/fa';
/// --- Importations des Modales ---
import AddModal from './AddModal';
import DetailsModal from './DetailsModal';
import EditModal from './EditModal';
import AddMarque from './AddMarque';
import HistoriqueModal from './HistoriqueModal';
import EcransModal from './EcransModal';
import CorbeilleModal from './CorbeilleModal';
import EtiquettesModal from './EtiquettesModal';
import { estEnStock, stockEnDernier, trierMateriels } from './triMateriels';
import SearchableSelect from '../../components/SearchableSelect/SearchableSelect';
import DateRangeFilter, { EMPTY_RANGE, isRangeActive, matchesDateRange } from '../../components/DateRangeFilter/DateRangeFilter';
import PageHeader from '../../components/PageHeader/PageHeader';
import ExcelImportPanel from '../../components/ExcelImportPanel/ExcelImportPanel';
import { paginationOptions, ACTIONS_COLUMN_ID } from '../../styles/dataTableTheme';
import { materielsTableStyles, statusConfig, statutConfig, systemeConfig, ETATS_PHYSIQUES } from './materielsTableConfig';
import { toneClass } from '../../utils/tones';
import { useMaterielImportExport } from './useMaterielImportExport';
import { demandeDansUrl } from '../../utils/demandeDansUrl';

import './Materiels.css';

const DEFAULT_STATUS = { emoji: '❓', tone: 'neutral' };

// Deux filtres indépendants :
// - le statut (onglets) se déduit de l'affectation, pas de etat_pc ;
// - l'état physique (pastilles « État ») est la valeur de etat_pc.
const isSansPoste = (materiel) => Boolean(materiel.est_vide);

const STATUTS = ['Affecté', 'Stock', 'Sans poste'];

const getStatut = (materiel) => {
    if (isSansPoste(materiel)) return 'Sans poste';
    if (estEnStock(materiel)) return 'Stock';
    return 'Affecté';
};

const ETAT_NON_DEFINI = 'Non défini';
// Une fiche « Sans poste » n'a pas de PC, donc pas d'état physique.
const getEtatPhysique = (materiel) => (isSansPoste(materiel) ? null : (materiel.etat_pc || ETAT_NON_DEFINI));

const matchesStatut = (materiel, statut) => !statut || getStatut(materiel) === statut;
const matchesEtat = (materiel, etat) => !etat || getEtatPhysique(materiel) === etat;

// ==========================================================
// --- Composant principal Materiels ---
// ==========================================================
function Materiels() {
const { user } = useAuth();
const userRole = user?.role || '';
const userIdN = user?.id_n ? String(user.id_n) : '';
// Droits de l'interface, alignés sur ceux que vérifie le backend (liste blanche :
// un rôle inconnu n'a ni boutons d'écriture ni vue sur tout le parc).
const voitToutLeParc = canViewAllMateriels(userRole);
const peutModifier = hasPermission(userRole, PERMISSIONS.MATERIELS_WRITE);
const peutSupprimer = hasPermission(userRole, PERMISSIONS.MATERIELS_DELETE);
// L'import des matériels (POST /api/import) et la gestion des marques
// (/api/marques) exigent stocks:write côté serveur
const peutEcrireStocks = hasPermission(userRole, PERMISSIONS.STOCKS_WRITE);
// Écrans et réaffectations : réservés à IT_ADMIN et DIRECTION côté serveur
// (requireRole), soit les rôles qui ont materiels:write
const peutAffecter = peutModifier;
// --- États ---
const [materiels, setMateriels] = useState([]);
const [loading, setLoading] = useState(false);
const [searchTerm, setSearchTerm] = useState('');
const [filterStatut, setFilterStatut] = useState('');
const [filterEtat, setFilterEtat] = useState('');
const [filterEquipe, setFilterEquipe] = useState('');
const [filterNomLocal, setFilterNomLocal] = useState('');
// Marque demandée dans l'adresse (/Materiels?marque=HP, lien du Dashboard Marques)
const [filterMarque, setFilterMarque] = useState(() => new URLSearchParams(window.location.search).get('marque') || '');
const [filterPeriode, setFilterPeriode] = useState(EMPTY_RANGE);
const [selectedMateriel, setSelectedMateriel] = useState(null);
const [modalType, setModalType] = useState(null);
const [isAddModalOpen, setIsAddModalOpen] = useState(false);
const [isAddMarqueOpen, setIsAddMarqueOpen] = useState(false);
const [isEcransModalOpen, setIsEcransModalOpen] = useState(false);
const [isCorbeilleOpen, setIsCorbeilleOpen] = useState(false);
const [isEtiquettesOpen, setIsEtiquettesOpen] = useState(() => peutModifier && demandeDansUrl('etiquettes'));
const [addMarqueKey] = useState(0);
const [isHistoriqueModalOpen, setIsHistoriqueModalOpen] = useState(false);
const [selectedMaterielForHistory, setSelectedMaterielForHistory] = useState(null);
const [successMessage, setSuccessMessage] = useState(null);
const [error] = useState(null);

// --- Fonctions de récupération des données ---
const fetchMateriels = useCallback(async () => {
    setLoading(true);
    try {
        const response = await apiClient.get('/materiels_all');
        setMateriels(response.data);
    } catch (error) {
        console.error("Erreur lors de la récupération des données:", error);
        MySwal.fire({
            icon: 'error', title: 'Erreur', text: error.response?.data?.error || 'Erreur lors de la récupération des données matériels.'
        });
    }
    setLoading(false);
}, []);

// --- Fonctions de cycle de vie ---
useEffect(() => {
    fetchMateriels();
}, [fetchMateriels]);

// --- Fonctions de gestion des modales ---
const handleOpenAddModal = useCallback(() => setIsAddModalOpen(true), []);
const handleCloseAddModal = useCallback(() => {
    setIsAddModalOpen(false);
    fetchMateriels();
}, [fetchMateriels]);

const handleOpenAddMarque = useCallback(() => {
    setIsAddMarqueOpen(true);
}, []);

const handleCloseAddMarque = useCallback(() => {
    setIsAddMarqueOpen(false);
    fetchMateriels();
}, [fetchMateriels]);

const handleResetFilters = useCallback(() => {
    setSearchTerm(''); setFilterStatut(''); setFilterEtat(''); setFilterEquipe(''); setFilterNomLocal(''); setFilterMarque(''); setFilterPeriode(EMPTY_RANGE);
}, []);

const handleMaterialAdded = useCallback(() => {
    fetchMateriels();
    setIsAddModalOpen(false);
    setSuccessMessage("Matériel ajouté avec succès !");
    setTimeout(() => setSuccessMessage(null), 3000);
}, [fetchMateriels]);

const handleView = useCallback((row) => {
    setSelectedMateriel(row);
    setModalType('details');
}, []);

const handleEdit = useCallback((row) => {
    setSelectedMateriel(row);
    setModalType('edit');
}, []);

// ✅ Fonction pour ouvrir le modal d'historique - utilise id_materiels
const handleOpenHistoriqueModal = useCallback((row) => {
    setSelectedMaterielForHistory(row);
    setIsHistoriqueModalOpen(true);
}, []);

// ✅ Fonction pour fermer le modal d'historique
const handleCloseHistoriqueModal = useCallback(() => {
    setIsHistoriqueModalOpen(false);
    setSelectedMaterielForHistory(null);
}, []);

const handleDeleteConfirm = useCallback(async (row, avecCompte = false) => {
    const materielId = row.id_materiels;

    try {
        const response = await apiClient.delete(`/materiels_all/${materielId}`, avecCompte ? { params: { compte: 1 } } : undefined);
        fetchMateriels();

        MySwal.fire({
            icon: 'success', title: 'Supprimé !', text: response.data?.message || 'Suppression effectuée.', timer: 3000, showConfirmButton: false
        });

    } catch (error) {
        console.error("Erreur de suppression:", error);
        const errorMessage = error.response?.data?.error || error.message || 'Erreur lors de la suppression.';
        MySwal.fire({
            icon: 'error',
            title: 'Erreur',
            text: `Échec de la suppression: ${errorMessage}`
        });
    }
}, [fetchMateriels]);

const confirmDelete = useCallback(async (row) => {
    const ecranEnStock = row.code_ecran ? ` Son écran ${row.code_ecran} repartira en stock.` : '';
    const boutons = { showCancelButton: true, ...swalButtons('danger'), confirmButtonText: 'Oui, supprimer', cancelButtonText: 'Annuler' };

    if (!isSansPoste(row)) {
        const result = await MySwal.fire({
            title: 'Confirmer la suppression',
            text: `Sortir de l'inventaire le PC en stock ${row.code_pc || ''} ? Il disparaîtra de la liste.${ecranEnStock} L'historique est conservé.`,
            icon: 'warning', ...boutons,
        });
        if (result.isConfirmed) handleDeleteConfirm(row);
        return;
    }

    // Fiche « Sans poste » : le compte de l'utilisateur et ses adresses e-mail
    // peuvent partir avec (case cochée par défaut, si le compte est supprimable).
    let compte = null;
    try {
        compte = (await apiClient.get(`/materiels_all/${row.id_materiels}/compte`)).data?.compte || null;
    } catch (error) {
        console.error('Lecture du compte lié impossible:', error);
    }

    const texteFiche = `Supprimer la fiche « Sans poste » de ${row.utilisateur} ? L'utilisateur disparaîtra de la liste et son matricule sera libéré.${ecranEnStock} L'historique est conservé.`;
    const proposerCompte = Boolean(compte?.supprimable);

    const result = await MySwal.fire({
        title: 'Confirmer la suppression',
        html: (
            <div style={{ textAlign: 'left' }}>
                <p>{texteFiche}</p>
                {proposerCompte && (
                    <div className="alert alert-warning py-2 mb-0">
                        Si la case ci-dessous est cochée, sont aussi supprimés <strong>définitivement</strong> :
                        <ul className="mb-1 mt-1">
                            <li>le compte (matricule {compte.id_n})</li>
                            {compte.emails.length > 0
                                ? compte.emails.map((email) => <li key={email}>l'adresse <strong>{email}</strong> et son mot de passe</li>)
                                : <li>aucune adresse e-mail</li>}
                        </ul>
                        {compte.documents > 0 && (
                            <small>Ses {compte.documents} document(s) déposé(s) vous seront rattachés.</small>
                        )}
                    </div>
                )}
                {compte && !compte.supprimable && (
                    <p className="text-muted mb-0"><small>Le compte sera conservé : {compte.raison}.</small></p>
                )}
            </div>
        ),
        ...(proposerCompte ? {
            input: 'checkbox',
            inputValue: 1,
            inputPlaceholder: `Supprimer aussi le compte et les adresses e-mail de ${row.utilisateur}`,
        } : {}),
        icon: 'warning', ...boutons,
    });
    if (result.isConfirmed) {
        handleDeleteConfirm(row, proposerCompte && Boolean(result.value));
    }
}, [handleDeleteConfirm]);

const closeModal = useCallback(() => {
    setSelectedMateriel(null); setModalType(null); fetchMateriels();
}, [fetchMateriels]);

// --- Fonctions de filtrage et recherche ---
// Tous les filtres sauf statut et état : base des compteurs
const materielsHorsEtat = useMemo(() => {
    return materiels.filter(materiel => {
        const lowerCaseSearch = searchTerm.toLowerCase();

        const id_n_string = materiel.id_n ? String(materiel.id_n) : ''; 
        const equipe = materiel.equipe || ''; 
        const utilisateur = materiel.utilisateur || ''; 
        const codePc = materiel.code_pc || ''; 
        const salle = materiel.salle || ''; 
        const nom_local = materiel.nom_local || ''; 
        const caracteristiques = materiel.caracteristiques || ''; 
        const etat_pc = materiel.etat_pc || ''; 
        const nom_marque = materiel.nom_marque || '';

        const searchMatch = 
            id_n_string.toLowerCase().includes(lowerCaseSearch) || equipe.toLowerCase().includes(lowerCaseSearch) || utilisateur.toLowerCase().includes(lowerCaseSearch) || codePc.toLowerCase().includes(lowerCaseSearch) || salle.toLowerCase().includes(lowerCaseSearch) || nom_local.toLowerCase().includes(lowerCaseSearch) || caracteristiques.toLowerCase().includes(lowerCaseSearch) || etat_pc.toLowerCase().includes(lowerCaseSearch) || nom_marque.toLowerCase().includes(lowerCaseSearch);

        const equipeMatch = !filterEquipe || equipe === filterEquipe;
        const nomLocalMatch = !filterNomLocal || nom_local === filterNomLocal;
        const marqueMatch = !filterMarque || nom_marque === filterMarque;

        const periodeMatch = matchesDateRange(materiel.date_pc, filterPeriode);

        const userMatch = voitToutLeParc || (id_n_string === userIdN);

        return searchMatch && equipeMatch && nomLocalMatch && marqueMatch && periodeMatch && userMatch;
    });
}, [materiels, searchTerm, filterEquipe, filterNomLocal, filterMarque, filterPeriode, voitToutLeParc, userIdN]);

// Stock à la fin : tableau, export et étiquettes suivent cet ordre
const filteredMateriels = useMemo(
    () => stockEnDernier(materielsHorsEtat.filter(m => matchesStatut(m, filterStatut) && matchesEtat(m, filterEtat))),
    [materielsHorsEtat, filterStatut, filterEtat]
);

// Compteurs des onglets : tiennent compte de l'état choisi, et inversement.
const statutCounts = useMemo(() => {
    const counts = { all: 0 };
    STATUTS.forEach(s => { counts[s] = 0; });
    materielsHorsEtat.forEach(m => {
        if (!matchesEtat(m, filterEtat)) return;
        counts.all++;
        counts[getStatut(m)]++;
    });
    return counts;
}, [materielsHorsEtat, filterEtat]);

// Pastilles « État » : états connus, puis valeurs libres (import), puis « Non défini ».
// Les compteurs suivent l'onglet de statut sélectionné.
const etatPastilles = useMemo(() => {
    const counts = {};
    let total = 0;
    materielsHorsEtat.forEach(m => {
        if (!matchesStatut(m, filterStatut)) return;
        total += 1;
        const etat = getEtatPhysique(m);
        if (etat) counts[etat] = (counts[etat] || 0) + 1;
    });
    const autres = Object.keys(counts)
        .filter(e => !ETATS_PHYSIQUES.includes(e) && e !== ETAT_NON_DEFINI)
        .sort((a, b) => a.localeCompare(b));
    const items = [...ETATS_PHYSIQUES, ...autres, ETAT_NON_DEFINI]
        .filter(e => ETATS_PHYSIQUES.includes(e) || counts[e])
        .map(e => ({ value: e, count: counts[e] || 0, ...(statusConfig[e] || DEFAULT_STATUS) }));
    return { total, items };
}, [materielsHorsEtat, filterStatut]);

// Une fiche « Sans poste » n'a pas d'état : on efface le filtre d'état.
const selectStatut = (key) => {
    const statut = key === 'all' ? '' : key;
    setFilterStatut(statut);
    if (statut === 'Sans poste') setFilterEtat('');
};

// --- Fonctions de rendu partagées (tableau + vue cartes) ---
const formatDate = useCallback((dateString) => {
    if (!dateString) return '';
    const dateObj = new Date(dateString);
    return dateObj.toLocaleDateString('fr-FR');
}, []);

const renderStatus = useCallback((row) => {
        const etat = getEtatPhysique(row);
        if (!etat) return <span className="text-muted" title="Pas de PC sur cette fiche">—</span>;
        const currentConfig = statusConfig[etat] || DEFAULT_STATUS;
        return (
            <span className={`mat-status-badge ${toneClass(currentConfig.tone)}`}>
                <span className="mat-status-emoji" aria-hidden="true">{currentConfig.emoji}</span>
                {etat}
            </span>
        );
}, []);

const renderSysteme = useCallback((row) => {
        const config = row.systeme && systemeConfig[row.systeme];
        if (!config) return <span className="text-muted" title="Système non renseigné">—</span>;
        const Icone = config.windows ? FaWindows : FaDesktop;
        return (
            <span className={`mat-status-badge mat-systeme-badge ${toneClass(config.tone)}`} title={config.aide}>
                <Icone aria-hidden="true" />
                {row.systeme}
            </span>
        );
}, []);

const renderDocumentsCount = useCallback((row) => {
        const count = row.documents_count || 0;
        return (
            <span className={`mat-doc-count ${count > 0 ? 'has-docs' : ''}`}>
                {count}
            </span>
        );
}, []);

const renderMarque = useCallback((row) => {
        const imageUrl = row.url;
        if (imageUrl && imageUrl !== 'Non assigné') {
            return (
                <div className="mat-marque-logo">
                    <img
                        src={imageUrl}
                        alt={`Logo ${row.nom_marque || 'marque'}`}
                        onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = '/chemin/vers/image-par-defaut.png';
                        }}
                    />
                </div>
            );
        }
        return (
            <div className="mat-marque-fallback">
                {row.nom_marque || "Pas d'image"}
            </div>
        );
}, []);

// Fiche « Sans poste » : pas de bouton Modifier (on lui attribue un PC via
// « Réaffecter le PC ») ; la supprimer libère le matricule.
// Supprimer : seulement les fiches « Sans poste » et les PC en stock ; un PC
// affecté passe d'abord par « Mettre en stock ».
const renderActions = useCallback((row) => (
        <div className="d-flex gap-1" role="group" aria-label="Actions">
            <button type="button" className="btn-icon btn-icon--info" onClick={() => handleView(row)} title="Voir détails" aria-label="Voir détails">
                <FaEye size={14} />
            </button>
            {peutModifier && !isSansPoste(row) && (
            <button type="button" className="btn-icon btn-icon--warning" onClick={() => handleEdit(row)} title="Modifier" aria-label="Modifier">
                <FaEdit size={14} />
            </button>
            )}
            <button type="button" className="btn-icon btn-icon--primary" onClick={() => handleOpenHistoriqueModal(row)} title="Historique" aria-label="Historique">
                <FaHistory size={14} />
            </button>
            {peutSupprimer && (isSansPoste(row) || row.id_n == null) && (
            <button type="button" className="btn-icon btn-icon--danger" onClick={() => confirmDelete(row)} title="Supprimer" aria-label="Supprimer">
                <FaTrash size={14} />
            </button>
            )}
        </div>
), [peutModifier, peutSupprimer, handleView, handleEdit, handleOpenHistoriqueModal, confirmDelete]);

// --- Colonnes du tableau ---
const columns = useMemo(() => [
    // Largeurs : colonnes courtes fixes (grow 0), assez larges pour une date
    // complète et un badge sur une ligne ; l'espace restant va surtout aux
    // Caractéristiques, puis à l'Utilisateur et à l'Équipe.
    { name: 'N°', selector: row => row.id_n, sortable: true, width: '62px', grow: 0, cell: row => (
        row.id_n == null
            ? <span className="badge bg-secondary" title="Poste en stock">Stock</span>
            : row.id_n
    ) },
    { name: 'Utilisateur', selector: row => row.utilisateur, sortable: true, minWidth: '116px', grow: 1, cell: row => (
        <div>
            <div>{row.utilisateur}</div>
            {isSansPoste(row) ? (
                <small className="text-muted fst-italic" title="Utilisateur sans PC (PC mis en stock ou réaffecté)">Sans poste</small>
            ) : !row.id_ecran && (
                <small className="text-muted fst-italic" title="Aucun écran affecté à ce poste">Sans écran</small>
            )}
        </div>
    ) },
    { name: 'Équipe', selector: row => row.equipe, sortable: true, minWidth: '110px', grow: 1, wrap: true },
    { name: 'Date PC', selector: row => row.date_pc, sortable: true, width: '100px', grow: 0, cell: row => formatDate(row.date_pc) },
    { name: 'Date Écran', selector: row => row.date_ecran, sortable: true, width: '115px', grow: 0, cell: row => formatDate(row.date_ecran) },
    { name: 'Marque', cell: renderMarque, ignoreRowClick: true, allowOverflow: true, button: true, sortable: true, width: '80px', grow: 0 },
    { name: 'Caractéristiques', selector: row => row.caracteristiques, minWidth: '165px', grow: 4, wrap: true },
    { name: 'État', selector: row => row.etat_pc, sortable: true, width: '120px', grow: 0, center: true, cell: renderStatus },
    { name: 'Système', selector: row => row.systeme || '', sortable: true, width: '130px', grow: 0, center: true, cell: renderSysteme },
    { name: 'Local(s)', selector: row => row.nom_local || 'Non attribué', sortable: true, minWidth: '106px', grow: 0.5, wrap: true },
    { id: ACTIONS_COLUMN_ID, name: 'Actions', cell: renderActions, ignoreRowClick: true, allowOverflow: true, button: true, width: '150px', grow: 0, center: true },
], [formatDate, renderMarque, renderStatus, renderSysteme, renderActions]);

// --- Carte matériel (vue en cartes, rôle USER) ---
const renderMaterielCard = useCallback((row) => (
    <div key={row.id_materiels} className="materiel-card">
        <div className="materiel-card-top">
            {renderMarque(row)}
            <div className="materiel-card-title">
                <div className="materiel-card-code">{row.code_pc || `Matériel #${row.id_n}`}</div>
                {row.caracteristiques && (
                    <div className="materiel-card-sub" title={row.caracteristiques}>{row.caracteristiques}</div>
                )}
            </div>
            {renderStatus(row)}
        </div>

        <div className="materiel-card-info">
            {row.utilisateur && (
                <div className="materiel-card-info-item">
                    <FaUserCircle />
                    <span>{row.utilisateur}</span>
                </div>
            )}
            <div className="materiel-card-info-item">
                <FaUsers />
                <span>{row.equipe || 'Aucune équipe'}</span>
            </div>
            <div className="materiel-card-info-item">
                <FaMapMarkerAlt />
                <span>{row.nom_local || 'Non attribué'}{row.salle ? ` • Salle ${row.salle}` : ''}</span>
            </div>
            {row.date_pc && (
                <div className="materiel-card-info-item">
                    <FaCalendarAlt />
                    <span>Acquis le {formatDate(row.date_pc)}</span>
                </div>
            )}
            {row.etat_batterie && (
                <div className="materiel-card-info-item">
                    <FaBatteryFull />
                    <span>Batterie : {row.etat_batterie}</span>
                </div>
            )}
            <div className="materiel-card-info-item">
                <FaFileUpload />
                <span>Documents</span>
                {renderDocumentsCount(row)}
            </div>
        </div>

        <div className="materiel-card-footer">
            {renderActions(row)}
        </div>
    </div>
), [renderMarque, renderStatus, renderDocumentsCount, renderActions, formatDate]);

// --- Import/Export Excel ---
const importExport = useMaterielImportExport({
    materiels, filteredMateriels, filterNomLocal, fetchMateriels, setFilterMarque,
    ouvertAuDepart: peutEcrireStocks && demandeDansUrl('importer'),
});
const { showImportSection, isImporting, toggleImportSection, handleExportExcel, handleExportByLocal } = importExport;

const hasActiveFilters = Boolean(searchTerm || filterStatut || filterEtat || filterEquipe || filterNomLocal || filterMarque || isRangeActive(filterPeriode));
const filterClass = (value) => `filter-pill ${value ? 'is-active' : ''}`;

// --- Rendu du JSX ---
return (
    <div className="container-fluid py-2 px-2 page-materiels">
        <PageHeader
            icon={<FaDesktop />}
            title={!voitToutLeParc ? 'Mon matériel' : 'Parc Informatique'}
            subtitle={!voitToutLeParc ? 'Consultez votre équipement et son état' : 'Gérez et suivez vos matériels en temps réel'}
            actions={
                <>
                    <Button className="btn-refresh" onClick={fetchMateriels} title="Rafraîchir les données" aria-label="Rafraîchir les données">
                        <FaSync />
                    </Button>

                    {peutEcrireStocks && (
                    <Button
                        className={`btn-pill btn-pill-success ${showImportSection ? 'active' : ''}`}
                        onClick={toggleImportSection}
                        disabled={isImporting}
                    >
                        {isImporting ? (
                            <Spinner animation="border" size="sm" />
                        ) : (
                            <FaFileImport size={14} />
                        )}
                        <span className="ms-2">{isImporting ? 'Import...' : 'Importer'}</span>
                    </Button>
                    )}

                    {!filterNomLocal && (
                        <Button className="btn-pill btn-pill-warning" onClick={handleExportExcel} title="Exporter tous les matériels">
                            <FaFileExcel size={14} />
                            <span className="ms-2">Exporter</span>
                        </Button>
                    )}

                    {filterNomLocal && (
                        <Button className="btn-pill btn-pill-warning" onClick={handleExportByLocal} title={`Exporter le local "${filterNomLocal}"`}>
                            <FaFileExcel size={14} />
                            <span className="ms-2">Exporter ce local</span>
                        </Button>
                    )}

                    {peutModifier && (
                    <Button className="btn-pill btn-pill-primary" onClick={handleOpenAddModal} title="Ajouter un nouveau poste (PC, utilisateur, écran)">
                        <FaPlus size={14} />
                        <span className="ms-2">Nouveau poste</span>
                    </Button>
                    )}

                    {peutEcrireStocks && (
                    <Button className="btn-pill btn-pill-secondary" onClick={handleOpenAddMarque} title="Gérer les marques de PC (ajout, modification, suppression)">
                        <FaTags size={14} />
                        <span className="ms-2">Marques PC</span>
                    </Button>
                    )}

                    {peutAffecter && (
                    <Button className="btn-pill btn-pill-info" onClick={() => setIsEcransModalOpen(true)} title="Liste des écrans et ajout en stock">
                        <FaDesktop size={14} />
                        <span className="ms-2">Écrans</span>
                    </Button>
                    )}

                    {peutModifier && (
                    <Button className="btn-pill btn-pill-secondary" onClick={() => setIsEtiquettesOpen(true)} disabled={loading} title="Imprimer les étiquettes QR des PC affichés (selon les filtres)">
                        <FaQrcode size={14} />
                        <span className="ms-2">Étiquettes</span>
                    </Button>
                    )}

                    {peutSupprimer && (
                    <Button className="btn-pill btn-pill-danger" onClick={() => setIsCorbeilleOpen(true)} title="Fiches supprimées ; restauration des PC sortis de l'inventaire">
                        <FaTrashRestore size={14} />
                        <span className="ms-2">Corbeille</span>
                    </Button>
                    )}
                </>
            }
        />

        {/* Import Excel */}
        {showImportSection && (
            <ExcelImportPanel
                {...importExport}
                title="Importer des matériels"
                successLabel="matériel(s) importé(s)"
                successFallback="Les matériels ont été importés avec succès."
                emptyResultMessage="L'import a été traité. Vérifiez votre fichier Excel."
            />
        )}

        {/* Carte principale */}
        <Card className="border-0 mat-main-card">
            <Card.Body className="p-4 p-lg-5">
                {/* Messages d'état */}
                {error && <Alert variant="danger" className="mb-3">{error}</Alert>}
                {successMessage && <Alert variant="success" className="mb-3">{successMessage}</Alert>}

                {/* Filtres */}
                <div className="row mb-3 g-3">
                    {voitToutLeParc && (
                    <div className="col-12">
                        <Tabs
                            activeKey={filterStatut || 'all'}
                            onSelect={selectStatut}
                            className="materiel-etat-tabs mb-0"
                            fill
                        >
                            <Tab eventKey="all" title={<span className="d-inline-flex align-items-center gap-2"><FaDesktop size={12} aria-hidden="true" />Tous ({statutCounts.all})</span>} />
                            {STATUTS.map(statut => (
                                <Tab key={statut} eventKey={statut} title={<span className="d-inline-flex align-items-center gap-2"><span aria-hidden="true">{statutConfig[statut].emoji}</span>{statut} ({statutCounts[statut]})</span>} />
                            ))}
                        </Tabs>
                        {filterStatut !== 'Sans poste' && (
                        <div className="mat-etat-pastilles" role="group" aria-label="Filtrer par état physique">
                            <button
                                type="button"
                                className={`mat-etat-pastille ${!filterEtat ? 'is-active' : ''}`}
                                aria-pressed={!filterEtat}
                                onClick={() => setFilterEtat('')}
                            >
                                Tous états <span className="mat-etat-pastille-count">{etatPastilles.total}</span>
                            </button>
                            {etatPastilles.items.map(e => (
                                <button
                                    key={e.value}
                                    type="button"
                                    className={`mat-etat-pastille ${toneClass(e.tone)} ${filterEtat === e.value ? 'is-active' : ''}`}
                                    aria-pressed={filterEtat === e.value}
                                    onClick={() => setFilterEtat(filterEtat === e.value ? '' : e.value)}
                                    disabled={!e.count && filterEtat !== e.value}
                                >
                                    <span aria-hidden="true">{e.emoji}</span>
                                    {e.value} <span className="mat-etat-pastille-count">{e.count}</span>
                                </button>
                            ))}
                        </div>
                        )}
                    </div>
                    )}
                    <div className="col-12 col-lg-3">
                        <InputGroup className="bg-light rounded-pill px-3 py-2 border-0 shadow-sm">
                            <InputGroup.Text className="bg-transparent border-0">
                                <FaSearch className="text-muted" aria-hidden="true" />
                            </InputGroup.Text>
                            <Form.Control
                                className="bg-transparent border-0 shadow-none p-0 mat-search-input"
                                placeholder="Rechercher..."
                                aria-label="Rechercher un matériel"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                            {searchTerm && (
                                <Button variant="link" className="text-muted p-0 ms-2 mat-search-input" onClick={() => setSearchTerm('')} aria-label="Effacer la recherche">
                                    <FaTimes />
                                </Button>
                            )}
                        </InputGroup>
                    </div>

                    {voitToutLeParc && (
                    <>
                    <div className="col-6 col-md-4 col-lg">
                        <SearchableSelect
                            value={filterEquipe}
                            onChange={setFilterEquipe}
                            placeholder="Equipes"
                            options={[...new Set(materiels.map(m => m.equipe).filter(Boolean))]}
                            styleClass={filterClass(filterEquipe)}
                        />
                    </div>

                    <div className="col-6 col-md-4 col-lg">
                        <Form.Select
                            value={filterNomLocal}
                            onChange={(e) => setFilterNomLocal(e.target.value)}
                            className={filterClass(filterNomLocal)}
                            aria-label="Filtrer par local"
                        >
                            <option value="">Locaux</option>
                            {[...new Set(materiels.map(m => m.nom_local).filter(Boolean))].map(nom_local => (
                                <option key={nom_local} value={nom_local}>{nom_local}</option>
                            ))}
                        </Form.Select>
                    </div>

                    <div className="col-6 col-md-4 col-lg">
                        <DateRangeFilter
                            value={filterPeriode}
                            onChange={setFilterPeriode}
                            placeholder="Date PC"
                            years={[...new Set(materiels.map(m => m.date_pc ? new Date(m.date_pc).getFullYear() : null).filter(y => y !== null))].sort((a, b) => b - a)}
                            styleClass={filterClass(isRangeActive(filterPeriode))}
                        />
                    </div>

                    <div className="col-6 col-md-4 col-lg">
                        <SearchableSelect
                            value={filterMarque}
                            onChange={setFilterMarque}
                            placeholder="Marques"
                            options={[...new Set(materiels.map(m => m.nom_marque).filter(Boolean))].sort((a, b) => a.localeCompare(b))}
                            styleClass={filterClass(filterMarque)}
                        />
                    </div>
                    </>
                    )}

                    <div className="col-auto">
                        <div className="d-flex gap-2 align-items-center">
                            <div className={`mat-results-pill ${hasActiveFilters ? 'is-filtered' : ''}`}>
                                <small>
                                    <strong>{filteredMateriels.length}</strong> {' '}résultat{filteredMateriels.length > 1 ? 's' : ''}
                                </small>
                            </div>
                            {hasActiveFilters && (
                                <button type="button" className="mat-reset-btn" onClick={handleResetFilters}>
                                    <FaTimes size={14} className="me-1" aria-hidden="true" />
                                    Réinitialiser
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Tableau */}
                {loading ? (
                    !voitToutLeParc ? (
                        <div className="p-5 text-center">
                            <div className="d-flex flex-column align-items-center gap-3">
                                <Spinner animation="grow" variant="primary" size="sm" />
                                <span className="mat-loading-text">Chargement des données...</span>
                            </div>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <DataTable
                                columns={columns}
                                data={[]}
                                pagination={false}
                                highlightOnHover={false}
                                pointerOnHover={false}
                                responsive
                                progressPending
                                progressComponent={
                                    <div className="p-5 text-center">
                                        <div className="d-flex flex-column align-items-center gap-3">
                                            <Spinner animation="grow" variant="primary" size="sm" />
                                            <span className="mat-loading-text">Chargement des données...</span>
                                        </div>
                                    </div>
                                }
                                customStyles={materielsTableStyles}
                            />
                        </div>
                    )
                ) : filteredMateriels.length === 0 ? (
                    !voitToutLeParc ? (
                        <div className="text-center py-5">
                            <div className="mat-empty-icon" aria-hidden="true">
                                <FaInbox />
                            </div>
                            <div className="mat-empty-title">
                                Aucun matériel trouvé
                            </div>
                            <div className="mat-empty-hint">
                                {searchTerm ? 'Essayez de modifier votre recherche' : 'Aucun matériel ne vous est attribué pour le moment'}
                            </div>
                        </div>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-sm mat-empty-table">
                                <thead>
                                    <tr>
                                        {columns.map((col, i) => (
                                            <th key={i}>{col.name}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr>
                                        <td colSpan={columns.length} className="text-center py-5">
                                            <div className="mat-empty-icon" aria-hidden="true">
                                                <FaInbox />
                                            </div>
                                            <div className="mat-empty-title">
                                                Aucun matériel trouvé
                                            </div>
                                            <div className="mat-empty-hint">
                                                {hasActiveFilters
                                                    ? 'Essayez de modifier vos filtres de recherche'
                                                    : 'Commencez par ajouter un matériel'}
                                            </div>
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    )
                ) : !voitToutLeParc ? (
                    <div className="materiel-card-grid">
                        {filteredMateriels.map(renderMaterielCard)}
                    </div>
                ) : (
                    <div className="table-responsive">
                        <DataTable
                            columns={columns}
                            data={filteredMateriels}
                            sortFunction={trierMateriels}
                            pagination
                            paginationPerPage={10}
                            paginationRowsPerPageOptions={[10, 25, 50, 100]}
                            paginationComponentOptions={paginationOptions}
                            highlightOnHover
                            pointerOnHover
                            responsive
                            customStyles={materielsTableStyles}
                        />
                    </div>
                )}
            </Card.Body>
        </Card>

        {/* ✅ Modales - Utilisation de id_materiels pour l'historique */}
        {isAddModalOpen && <AddModal onClose={handleCloseAddModal} onMaterialAdded={handleMaterialAdded} />}
        {modalType === 'details' && selectedMateriel && <DetailsModal isOpen={true} onClose={closeModal} data={selectedMateriel} canManage={peutAffecter} />}
        {modalType === 'edit' && selectedMateriel && <EditModal isOpen={true} onClose={closeModal} data={selectedMateriel} />}
        
        {/* ✅ MODAL HISTORIQUE CORRIGÉ - Utilise id_materiels */}
        {isHistoriqueModalOpen && selectedMaterielForHistory && (
            <HistoriqueModal
                isOpen={isHistoriqueModalOpen}
                onClose={handleCloseHistoriqueModal}
                // ✅ CRUCIAL : Utiliser id_materiels (l'ID primaire) au lieu de id_n
                materielId={selectedMaterielForHistory.id_materiels}
                materielData={selectedMaterielForHistory}
            />
        )}
        
        {isEcransModalOpen && <EcransModal onClose={() => setIsEcransModalOpen(false)} onEcranModifie={fetchMateriels} />}
        {isCorbeilleOpen && <CorbeilleModal onClose={() => setIsCorbeilleOpen(false)} onRestored={fetchMateriels} />}
        {isEtiquettesOpen && !loading && <EtiquettesModal materiels={filteredMateriels} parc={materiels} onClose={() => setIsEtiquettesOpen(false)} onCodesAttribues={fetchMateriels} />}

        <div className={isAddMarqueOpen ? undefined : 'd-none'}>
            <AddMarque
                key={addMarqueKey}
                show={isAddMarqueOpen}
                onClose={handleCloseAddMarque}
                onMarqueAdded={fetchMateriels}
            />
        </div>
    </div>
);
}

export default Materiels;