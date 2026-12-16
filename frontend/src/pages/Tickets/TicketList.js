import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import DataTable from 'react-data-table-component';
import { Button, Alert, Spinner } from 'react-bootstrap';
import {
  FaList, FaCheckCircle,
  FaDownload, FaSyncAlt, FaPlus, FaSearch, FaTimes,
  FaClock, FaPaperPlane,
  FaUser, FaUndo, FaLaptop,
  FaArrowRight, FaInfoCircle, FaTicketAlt, FaCommentDots, FaStopwatch
} from 'react-icons/fa';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { MySwal, swalButtons } from '../../utils/swal';
import { toneClass } from '../../utils/tones';
import { dateDuJour } from '../../utils/dateDuJour';
import { comparerDelais, estEnRetard, etatDelai, resolusATemps } from '../../utils/delais';
import { STATUS_CONFIG, PRIORITY_CONFIG, TICKET_STATUSES, typeTicket } from './ticketConfig';
import TicketModal from './TicketModal';
import TicketDetailsModal from './TicketDetailsModal';
import CloseTicketModal from './CloseTicketModal';
import AssignTicketModal from './AssignTicketModal';
import './Tickets.css';
import AppModal from '../../components/AppModal/AppModal';
import PageHeader from '../../components/PageHeader/PageHeader';
import { tableStyles, compactColumns, paginationOptions, ACTIONS_COLUMN_ID } from '../../styles/dataTableTheme';
import { getTickets, deleteTicket, updateTicket, fetchCommentairesByTicket, addCommentaire, deleteCommentaire } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { hasPermission, PERMISSIONS } from '../../config/api';

// Thème commun des tableaux + spécificités de la page
const tableCustomStyles = tableStyles({
  ...compactColumns,
  rows: { style: { fontSize: '13px', minHeight: '60px' } },
});

const estFerme = (ticket) => ticket.statut === 'RESOLU' || Boolean(ticket.fermeture);
// Ticket ouvert en attente de prise en charge par la DSI
const estNonAssigne = (ticket) => !ticket.idAssigne && !estFerme(ticket);

const ExpandableComments = ({ data }) => {
  const { user } = useAuth();
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  const ticketId = data.idTicket;
  // IT_ADMIN/DIRECTION peuvent supprimer tout commentaire ; un USER seulement les siens
  // (l'auteur d'un commentaire est identifié par son id_n).
  const isTicketAdmin = hasPermission(user?.role, PERMISSIONS.TICKETS_CLOSE);
  const canDeleteComment = (c) => isTicketAdmin || (user?.id_n !== '' && String(c.idAuteur) === String(user?.id_n));

  const fetchComments = useCallback(async (id) => {
    setCommentsLoading(true);
    try {
      const data = await fetchCommentairesByTicket(id);
      setComments(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erreur fetchCommentairesByTicket:', err);
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ticketId) fetchComments(ticketId);
  }, [ticketId, fetchComments]);

  const handleAddComment = async (e) => {
    e.preventDefault();
    const contenu = newComment.trim();
    if (!contenu || !ticketId) return;
    setCommentSubmitting(true);
    try {
      // L'auteur est l'utilisateur connecté, déduit côté serveur
      await addCommentaire({ contenu, idTicket: ticketId });
      setNewComment('');
      await fetchComments(ticketId);
    } catch (err) {
      MySwal.fire({ icon: 'error', title: 'Erreur', text: err.message || 'Échec de l\'ajout du commentaire.' });
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleDeleteComment = async (id) => {
    const result = await MySwal.fire({
      icon: 'question', title: 'Supprimer', text: 'Voulez-vous supprimer ce commentaire ?',
      showCancelButton: true, confirmButtonText: 'Supprimer', cancelButtonText: 'Annuler',
      ...swalButtons('danger'),
    });
    if (!result.isConfirmed) return;
    try {
      await deleteCommentaire(id);
      await fetchComments(ticketId);
    } catch (err) {
      MySwal.fire({ icon: 'error', title: 'Erreur', text: err.message || 'Échec de la suppression.' });
    }
  };

  const isClosed = estFerme(data);

  return (
    <div className="tck-comments-section tck-comments-section--expanded">
      {commentsLoading ? (
        <div className="tck-loading-inline">
          <Spinner animation="border" size="sm" />
          <span>Chargement des commentaires...</span>
        </div>
      ) : comments.length === 0 ? (
        <p className="tck-comments-empty">Aucun commentaire pour ce ticket.</p>
      ) : (
        <div className="tck-comment-list">
          {comments.map((c) => {
            // nomAuteur : nom enregistré avec le commentaire, seul disponible si l'auteur a été supprimé
            const auteurNom = c.auteur?.materiel?.utilisateur || c.nomAuteur || c.auteur?.emails?.[0]?.email || 'Utilisateur';
            const auteurEquipe = c.auteur?.materiel?.equipe || '';
            return (
              <div key={c.idCommentaire} className="tck-comment-item">
                <div className="tck-comment-header">
                  <span className="tck-comment-avatar">{auteurNom.charAt(0).toUpperCase()}</span>
                  <span className="tck-comment-meta">
                    <span className="tck-comment-author">{auteurNom}</span>
                    {auteurEquipe && <span className="tck-comment-team">{auteurEquipe}</span>}
                    <span className="tck-comment-date">{c.datePubli ? new Date(c.datePubli).toLocaleString('fr-FR') : ''}</span>
                  </span>
                  {!isClosed && canDeleteComment(c) && (
                    <button type="button" className="tck-comment-delete-btn" onClick={() => handleDeleteComment(c.idCommentaire)} title="Supprimer" aria-label="Supprimer le commentaire">
                      <FaTimes size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="tck-comment-content">{c.contenu}</p>
              </div>
            );
          })}
        </div>
      )}

      {!isClosed && (
        <form className="tck-comment-form" onSubmit={handleAddComment}>
          <textarea
            className="tck-comment-textarea"
            placeholder="Ajouter un commentaire..."
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            rows={3}
          />
          <div className="d-flex justify-content-end mt-2">
            <button type="submit" className="tck-comment-submit-btn" disabled={commentSubmitting || !newComment.trim()}>
              <FaPaperPlane size={12} className="tck-btn-icon" aria-hidden="true" />
              {commentSubmitting ? 'Envoi...' : 'Commenter'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

const TicketList = () => {
  const { user } = useAuth();
  // Assigner, fermer et supprimer un ticket sont réservés à IT_ADMIN/DIRECTION
  const canManageTickets = hasPermission(user?.role, PERMISSIONS.TICKETS_CLOSE);

  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Liens entrants, lus une seule fois puis retirés de l'adresse :
  //   ?ticket=12                  e-mails : détail du ticket
  //   ?nouveau=1&materiel=7       fiche d'un poste (QR) : nouveau ticket sur ce poste
  //   &ecran=ECR-12              fiche d'un écran (QR) : code rappelé dans la description
  //   ?suivi=EN_RETARD, ?statut=  accueil : liste filtrée
  const [searchParams, setSearchParams] = useSearchParams();
  const [lien] = useState(() => ({
    ticketId: parseInt(searchParams.get('ticket'), 10) || null,
    nouveau: searchParams.get('nouveau') === '1',
    materielId: parseInt(searchParams.get('materiel'), 10) || null,
    ecran: (searchParams.get('ecran') || '').slice(0, 200),
    suivi: ['EN_RETARD', 'NON_ASSIGNES'].includes(searchParams.get('suivi')) ? searchParams.get('suivi') : '',
    statut: TICKET_STATUSES.includes(searchParams.get('statut')) ? searchParams.get('statut') : '',
  }));
  useEffect(() => {
    if (searchParams.toString()) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatut, setFilterStatut] = useState(lien.statut);
  const [filterPriorite, setFilterPriorite] = useState('');
  // '' | 'NON_ASSIGNES' | 'EN_RETARD'
  const [filterSuivi, setFilterSuivi] = useState(canManageTickets ? lien.suivi : '');

  const [showModal, setShowModal] = useState(lien.nouveau
    ? { show: true, type: 'add', data: lien.materielId
        ? { idMateriels: lien.materielId, description: lien.ecran ? `Écran ${lien.ecran} : ` : '' }
        : null }
    : { show: false, type: '', data: null });
  const [showDetailsModal, setShowDetailsModal] = useState({ show: Boolean(lien.ticketId), ticketId: lien.ticketId });
  const [showCloseModal, setShowCloseModal] = useState({ show: false, ticketId: null });
  const [assignTicketData, setAssignTicketData] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [processing, setProcessing] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getTickets();
      setTickets(Array.isArray(data) ? data : (data.tickets || []));
    } catch (err) {
      console.error('Erreur getTickets:', err);
      setError(err.message || 'Erreur lors du chargement des tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  // --- Handlers des modales ---
  const handleOpenAdd = useCallback(() => setShowModal({ show: true, type: 'add', data: null }), []);
  const handleOpenEdit = useCallback((row) => setShowModal({ show: true, type: 'edit', data: row }), []);
  const handleCloseModal = useCallback(() => setShowModal({ show: false, type: '', data: null }), []);

  const handleOpenDetails = useCallback((row) => setShowDetailsModal({ show: true, ticketId: row.idTicket }), []);
  const handleCloseDetails = useCallback(() => setShowDetailsModal({ show: false, ticketId: null }), []);

  const handleOpenClose = useCallback((row) => setShowCloseModal({ show: true, ticketId: row.idTicket }), []);
  const handleCloseClose = useCallback(() => setShowCloseModal({ show: false, ticketId: null }), []);

  const handleCloseAssign = useCallback(() => setAssignTicketData(null), []);

  const handleSaveSuccess = useCallback(() => {
    fetchTickets();
    MySwal.fire({ icon: 'success', title: 'Succès', text: 'Ticket enregistré avec succès.', timer: 2000, showConfirmButton: false });
  }, [fetchTickets]);

  const handleSaveError = useCallback((err) => {
    MySwal.fire({ icon: 'error', title: 'Erreur', text: err?.message || 'Une erreur est survenue.' });
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchTerm(''); setFilterStatut(''); setFilterPriorite(''); setFilterSuivi('');
  }, []);

  // --- Suppression ---
  const confirmDelete = useCallback((id) => {
    setDeleteId(id);
  }, []);

  const handleDeleteConfirmed = useCallback(async () => {
    if (!deleteId) return;
    setProcessing(true);
    try {
      await deleteTicket(deleteId);
      setTickets((prev) => prev.filter((t) => t.idTicket !== deleteId));
      MySwal.fire({ icon: 'success', title: 'Supprimé !', text: 'Le ticket a été supprimé.', timer: 2000, showConfirmButton: false });
    } catch (err) {
      MySwal.fire({ icon: 'error', title: 'Erreur', text: err.message || 'Échec de la suppression.' });
    } finally {
      setProcessing(false);
      setDeleteId(null);
    }
  }, [deleteId]);

  // --- Réouverture ---
  const handleReopen = useCallback(async (row) => {
    const { isConfirmed } = await MySwal.fire({
      icon: 'question',
      title: 'Rouvrir le ticket ?',
      text: `${row.numeroTicket} repassera « En cours » et sa fiche de solution sera supprimée. L'intervention reste dans l'historique.`,
      showCancelButton: true,
      confirmButtonText: 'Rouvrir',
      cancelButtonText: 'Annuler',
    });
    if (!isConfirmed) return;
    try {
      await updateTicket(row.idTicket, { statut: 'EN_COURS' });
      await fetchTickets();
    } catch (err) {
      MySwal.fire({ icon: 'error', title: 'Erreur', text: err.message || 'Échec de la réouverture.' });
    }
  }, [fetchTickets]);

  // --- Filtrage ---
  const filteredTickets = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return tickets.filter((t) => {
      const searchMatch =
        !term ||
        (t.numeroTicket || '').toLowerCase().includes(term) ||
        (t.titre || '').toLowerCase().includes(term) ||
        (t.nomDemandeurFormate || t.nomDemandeur || '').toLowerCase().includes(term) ||
        (t.equipeDemandeur || t.demandeur?.materiel?.equipe || '').toLowerCase().includes(term) ||
        (t.nomAssigneFormate || t.nomAssigne || '').toLowerCase().includes(term) ||
        (t.description || '').toLowerCase().includes(term);

      const statutMatch = !filterStatut || t.statut === filterStatut;
      const prioriteMatch = !filterPriorite || t.priorite === filterPriorite;

      const suiviMatch = !filterSuivi
        || (filterSuivi === 'EN_RETARD' ? estEnRetard(t) : estNonAssigne(t));

      return searchMatch && statutMatch && prioriteMatch && suiviMatch;
    }).sort((a, b) => {
      if (filterSuivi === 'EN_RETARD') return comparerDelais(a, b);
      // Ticket ouvert depuis un e-mail : en tête, discussion dépliée sous le détail
      return Number(b.idTicket === lien.ticketId) - Number(a.idTicket === lien.ticketId);
    });
  }, [tickets, searchTerm, filterStatut, filterPriorite, filterSuivi, lien.ticketId]);

  // --- Export Excel ---
  const parseFormattedNameExport = (formatted) => {
    if (!formatted) return null;
    const match = formatted.match(/^N°\s*(\d+)\s*:\s*(.+?)\s*\(([^)]*)\)\s*$/);
    if (match) {
      return { id_n: match[1], nom: match[2].trim(), equipe: match[3].trim() };
    }
    return null;
  };

  const handleExportExcel = useCallback(() => {
    const dataToExport = filteredTickets.map((t) => {
      const parsedDemandeur = parseFormattedNameExport(t.nomDemandeurFormate);
      const parsedAssigne = parseFormattedNameExport(t.nomAssigneFormate);
      return {
        'N° Ticket': t.numeroTicket,
        'Type': t.titre,
        'Description': t.description,
        'Statut': STATUS_CONFIG[t.statut]?.label || t.statut,
        'Priorité': PRIORITY_CONFIG[t.priorite]?.label || t.priorite,
        'Demandeur': parsedDemandeur?.nom || t.nomDemandeur || t.demandeur?.utilisateur || t.demandeur?.email_1 || '',
        'ID Demandeur': parsedDemandeur?.id_n || t.demandeur?.id_n || '',
        'Équipe demandeur': parsedDemandeur?.equipe || t.demandeur?.materiel?.equipe || t.equipeDemandeur || '',
        'Matériel': t.materiels?.caracteristiques || t.materiels?.nom_materiel || `ID: ${t.idMateriels}`,
        'Local': t.materiels?.local?.nom_local || '—',
        'Assigné à': parsedAssigne?.nom || t.nomAssigne || t.assigne?.utilisateur || t.assigne?.email_1 || '',
        'ID Assigné': parsedAssigne?.id_n || t.assigneA?.id_n || '',
        'Équipe assigné': parsedAssigne?.equipe || t.assigne?.materiel?.equipe || '',
        'Créé le': t.dateCreation ? new Date(t.dateCreation).toLocaleDateString('fr-FR') : '',
        'À résoudre avant le': t.dateLimite ? new Date(t.dateLimite).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '',
        'Délai': etatDelai(t)?.texte || '',
        'Mis à jour le': t.dateMaj ? new Date(t.dateMaj).toLocaleDateString('fr-FR') : '',
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const range = XLSX.utils.decode_range(worksheet['!ref']);
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const addr = XLSX.utils.encode_cell({ c: C, r: 0 });
      if (worksheet[addr]) worksheet[addr].s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '4F46E5' } } };
    }
    worksheet['!cols'] = [
      { wch: 12 }, { wch: 30 }, { wch: 45 }, { wch: 12 }, { wch: 12 },
      { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 25 }, { wch: 18 },
      { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 14 }, { wch: 20 }, { wch: 14 }, { wch: 16 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Tickets');
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    saveAs(blob, `tickets_${dateDuJour()}.xlsx`);
  }, [filteredTickets]);

  // --- Colonnes ---
  const columns = useMemo(() => {
    const formatDate = (value) => (value ? new Date(value).toLocaleDateString('fr-FR') : '—');

    // Pastille du type + sous-type ; titre libre pour un ancien ticket sans type
    const renderType = (row) => {
      const cfg = typeTicket(row);
      if (!cfg) return <span className="tck-type-cell">{row.titre}</span>;
      return (
        <span className="tck-type-cell" title={row.titre}>
          <span className={`tck-type-tag tone-chip ${toneClass(cfg.tone)}`}>{cfg.label}</span>
          {cfg.sousType}
        </span>
      );
    };

    const renderStatus = (row) => {
      const cfg = STATUS_CONFIG[row.statut] || STATUS_CONFIG.NOUVEAU;
      const Icon = cfg.icon;
      return (
        <span className={`tck-status-badge tone-chip ${toneClass(cfg.tone)}`}>
          <Icon size={11} className="tck-badge-icon" aria-hidden="true" /> {cfg.label}
        </span>
      );
    };

    const renderPriority = (row) => {
      const cfg = PRIORITY_CONFIG[row.priorite] || PRIORITY_CONFIG.MOYENNE;
      const Icon = cfg.icon;
      return (
        <span className={`tck-priority-badge tone-chip ${toneClass(cfg.tone)}`}>
          <Icon size={11} className="tck-badge-icon" aria-hidden="true" /> {cfg.label}
        </span>
      );
    };

    // Suivi du délai cible, avec la date de création dessous
    const renderDelai = (row) => {
      const delai = etatDelai(row);
      const creation = formatDate(row.dateCreation);
      if (!delai) return creation;
      const limite = new Date(row.dateLimite).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
      return (
        <span className="tck-delai" title={`Créé le ${creation}, à résoudre avant le ${limite}`}>
          <span className={`tck-delai-badge tone-chip ${toneClass(delai.tone)}`}>{delai.texte}</span>
          <span className="tck-delai-creation">{creation}</span>
        </span>
      );
    };

    const renderMateriel = (row) => {
      const materielLabel = row.materiels?.caracteristiques || row.materiels?.nom_materiel;
      const idMat = row.idMateriels ? `ID: ${row.idMateriels}` : null;
      const label = materielLabel || idMat || '—';
      // « HP EliteBook 840 G8 / i5-1145G7 / 16Go RAM » : le modèle seul, le reste au survol
      const modele = label.split('/')[0].trim() || label;
      return (
        <span className="tck-materiel" title={label}>
          <FaLaptop size={12} className="tck-materiel-icon" aria-hidden="true" />
          <span className="tck-materiel-nom">{modele}</span>
        </span>
      );
    };

    const renderUserChip = ({ nom, equipe, isInconnu, unassignedLabel, icon }) => {
      if (isInconnu) {
        return (
          <span className="tck-unassigned" title={unassignedLabel}>
            {icon && <span className="tck-unassigned-icon" aria-hidden="true">{icon}</span>}
            {unassignedLabel}
          </span>
        );
      }

      return (
        <span
          className="tck-user"
          title={equipe ? `${nom} — ${equipe}` : nom}
        >
          <span className="tck-user-info">
            <span className="tck-user-name">{nom}</span>
            {equipe && <span className="tck-user-team">{equipe}</span>}
          </span>
        </span>
      );
    };

    const parseFormattedName = (formatted) => {
      if (!formatted) return null;
      const match = formatted.match(/^N°\s*(\d+)\s*:\s*(.+?)\s*\(([^)]*)\)\s*$/);
      if (match) {
        return { id_n: match[1], nom: match[2].trim(), equipe: match[3].trim() };
      }
      return null;
    };

    const renderDemandeur = (row) => {
      let nom = row.nomDemandeur || row.demandeur?.utilisateur || row.demandeur?.email_1 || '';
      let equipe = row.demandeur?.materiel?.equipe || '';
      let id_n = row.demandeur?.id_n;

      const parsed = parseFormattedName(row.nomDemandeurFormate);
      if (parsed) {
        id_n = parsed.id_n;
        nom = parsed.nom;
        equipe = parsed.equipe || equipe;
      }

      const formattedNom = id_n ? `N° ${id_n} : ${nom}` : nom;
      const isInconnu = !nom || nom === 'Inconnu' || nom === 'N/A' || nom === '—';
      return renderUserChip({ nom: formattedNom, equipe, isInconnu, unassignedLabel: 'Inconnu' });
    };

    const renderAssigne = (row) => {
      let nom = row.nomAssigne || row.assigne?.utilisateur || row.assigne?.email_1 || '';
      let equipe = row.assigne?.materiel?.equipe || '';
      let id_n = row.assigneA?.id_n;

      const parsed = parseFormattedName(row.nomAssigneFormate);
      if (parsed) {
        id_n = parsed.id_n;
        nom = parsed.nom;
        equipe = parsed.equipe || equipe;
      }

      const formattedNom = id_n ? `N° ${id_n} : ${nom}` : nom;
      const isInconnu = !nom || nom === 'Inconnu' || nom === 'N/A' || nom === '—';
      return renderUserChip({ nom: formattedNom, equipe, isInconnu, unassignedLabel: 'Non assigné', icon: <FaUser size={12} /> });
    };


    const renderActions = (row) => {
      const isClosed = estFerme(row);
      const libelleAssigner = row.idAssigne ? 'Réassigner' : 'Prendre en charge';
      return (
        <div className="d-flex align-items-center gap-1" role="group" aria-label="Actions">
          <button type="button" className="btn-icon btn-icon--info" onClick={() => handleOpenDetails(row)} title="Voir détails" aria-label="Voir détails">
            <FaInfoCircle size={14} aria-hidden="true" />
          </button>
          {isClosed && (
            <span className="tck-closed-pill">
              Résolu
            </span>
          )}
          {!isClosed && (
            <button type="button" className="btn-icon btn-icon--warning" onClick={() => handleOpenEdit(row)} title="Modifier" aria-label="Modifier">
              <FaPaperPlane size={14} className="tck-icon-tilt" aria-hidden="true" />
            </button>
          )}
          {canManageTickets && !isClosed && (
            <button type="button" className="btn-icon btn-icon--primary" onClick={() => setAssignTicketData(row)} title={libelleAssigner} aria-label={libelleAssigner}>
              <FaUser size={14} aria-hidden="true" />
            </button>
          )}
          {canManageTickets && !isClosed && (
            <button type="button" className="btn-icon btn-icon--success" onClick={() => handleOpenClose(row)} title="Résolu" aria-label="Résolu">
              <FaCheckCircle size={14} aria-hidden="true" />
            </button>
          )}
          {canManageTickets && isClosed && (
            <button type="button" className="btn-icon btn-icon--warning" onClick={() => handleReopen(row)} title="Rouvrir" aria-label="Rouvrir">
              <FaUndo size={13} aria-hidden="true" />
            </button>
          )}
          {canManageTickets && (
            <button type="button" className="btn-icon btn-icon--danger" onClick={() => confirmDelete(row.idTicket)} title="Supprimer" aria-label="Supprimer">
              <FaTimes size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      );
    };

    return [
      { name: 'N° Ticket', selector: (row) => row.numeroTicket, sortable: true, minWidth: '145px', grow: 0 },
      { name: 'Type', selector: (row) => row.titre, cell: renderType, sortable: true, minWidth: '135px', grow: 2 },
      { name: 'Demandeur', cell: renderDemandeur, sortable: true, sortFunction: (a, b) => {
          const na = a.nomDemandeurFormate || a.nomDemandeur || a.demandeur?.utilisateur || a.demandeur?.email_1 || '';
          const nb = b.nomDemandeurFormate || b.nomDemandeur || b.demandeur?.utilisateur || b.demandeur?.email_1 || '';
          return na.localeCompare(nb, 'fr', { sensitivity: 'base' });
        }, minWidth: '134px', grow: 1 },
      { name: 'Matériel', cell: renderMateriel, sortable: true, minWidth: '115px', grow: 1.5 },
      { name: 'Local', cell: (row) => row.materiels?.local?.nom_local || '—', sortable: true, minWidth: '88px', grow: 1 },
      { name: 'Assigné à', cell: renderAssigne, sortable: true, minWidth: '128px', grow: 1 },
      { name: 'Statut', cell: renderStatus, sortable: true, minWidth: '110px', grow: 0, center: true },
      { name: 'Priorité', cell: renderPriority, sortable: true, minWidth: '108px', grow: 0, center: true },
      canManageTickets
        ? { name: 'Délai', cell: renderDelai, sortable: true, sortFunction: comparerDelais, minWidth: '98px', grow: 0, center: true }
        : { name: 'Créé le', selector: (row) => row.dateCreation, cell: (row) => formatDate(row.dateCreation), sortable: true, minWidth: '98px', grow: 0, center: true },
      { id: ACTIONS_COLUMN_ID, name: 'Actions', cell: renderActions, ignoreRowClick: true, allowOverflow: true, button: true, width: '184px', grow: 0, center: true },
    ];
  }, [handleOpenDetails, handleOpenEdit, handleOpenClose, handleReopen, confirmDelete, canManageTickets]);

  const totalTickets = tickets.length;
  const ticketsNonAssignes = tickets.filter(estNonAssigne).length;
  const ticketsEnRetard = tickets.filter((t) => estEnRetard(t)).length;
  const aTemps = resolusATemps(tickets);
  const openTickets = tickets.filter((t) => t.statut !== 'RESOLU').length;
  const inProgressTickets = tickets.filter((t) => t.statut === 'EN_COURS').length;
  const resolvedTickets = tickets.filter((t) => t.statut === 'RESOLU').length;

  return (
    <div className="tck-page container-fluid py-2 px-2">
      <PageHeader
        icon={<FaTicketAlt />}
        title="Gestion des Tickets"
        subtitle="Suivez et traitez les demandes de support"
        background="var(--gradient-primary-dark)"
        actions={
          <>
            <button type="button" className="btn-refresh" onClick={fetchTickets} title="Rafraîchir" aria-label="Rafraîchir">
              <FaSyncAlt aria-hidden="true" />
            </button>
            <button type="button" className="btn-pill btn-pill-warning" onClick={handleExportExcel} disabled={loading || filteredTickets.length === 0}>
              <FaDownload size={15} aria-hidden="true" />
              <span>Exporter</span>
            </button>
            <button type="button" className="btn-pill btn-pill-primary" onClick={handleOpenAdd}>
              <FaPlus size={16} aria-hidden="true" />
              <span>Ajouter</span>
            </button>
          </>
        }
      />

      {/* Statistiques rapides */}
      <div className="tck-stats row g-3 mb-4">
        <div className="col-6 col-md">
          <div className="tck-stat-card">
            <div className="tck-stat-icon tck-stat-total" aria-hidden="true"><FaList /></div>
            <div>
              <div className="tck-stat-value">{totalTickets}</div>
              <div className="tck-stat-label">Total des tickets</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md">
          <div className="tck-stat-card">
            <div className="tck-stat-icon tck-stat-open" aria-hidden="true"><FaClock /></div>
            <div>
              <div className="tck-stat-value">{openTickets}</div>
              <div className="tck-stat-label">Tickets ouverts</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md">
          <div className="tck-stat-card">
            <div className="tck-stat-icon tck-stat-inprogress" aria-hidden="true"><FaSyncAlt /></div>
            <div>
              <div className="tck-stat-value">{inProgressTickets}</div>
              <div className="tck-stat-label">Tickets en cours</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-md">
          <div className="tck-stat-card">
            <div className="tck-stat-icon tck-stat-resolved" aria-hidden="true"><FaCheckCircle /></div>
            <div>
              <div className="tck-stat-value">{resolvedTickets}</div>
              <div className="tck-stat-label">Tickets résolus</div>
            </div>
          </div>
        </div>
        {canManageTickets && (
          <div className="col-12 col-md">
            <div className="tck-stat-card" title="Tickets résolus avant la date limite de leur priorité, sur les 30 derniers jours">
              <div className="tck-stat-icon tck-stat-delai" aria-hidden="true"><FaStopwatch /></div>
              <div>
                <div className="tck-stat-value">{aTemps.pourcentage === null ? '—' : `${aTemps.pourcentage} %`}</div>
                <div className="tck-stat-label">À temps (30 jours)</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Filtres */}
      <div className="tck-filters-card mb-3 p-3 rounded-3">
        <div className="row g-2 align-items-center">
          <div className={`col-12 ${canManageTickets ? 'col-md-4' : 'col-md-5'}`}>
            <div className="input-group">
              <span className="input-group-text tck-search-icon" aria-hidden="true"><FaSearch /></span>
              <input
                type="text"
                className="form-control tck-search-input"
                placeholder="Rechercher par n°, type, demandeur..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button type="button" className="btn tck-clear-btn" onClick={() => setSearchTerm('')} title="Effacer" aria-label="Effacer la recherche">
                  <FaTimes aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div className={`col-6 ${canManageTickets ? 'col-md-2' : 'col-md-3'}`}>
            <div className="tck-select-wrapper">
              <select className="form-select tck-select" value={filterStatut} onChange={(e) => setFilterStatut(e.target.value)}>
                <option value="">Tous les statuts</option>
                {TICKET_STATUSES.map(key => (
                  <option key={key} value={key}>{STATUS_CONFIG[key].label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className={`col-6 ${canManageTickets ? 'col-md-2' : 'col-md-3'}`}>
            <div className="tck-select-wrapper">
              <select className="form-select tck-select" value={filterPriorite} onChange={(e) => setFilterPriorite(e.target.value)}>
                <option value="">Toutes les priorités</option>
                {Object.entries(PRIORITY_CONFIG).map(([key, cfg]) => (
                  <option key={key} value={key}>{cfg.label}</option>
                ))}
              </select>
            </div>
          </div>
          {canManageTickets && (
            <div className="col-12 col-md-3">
              <div className="tck-select-wrapper">
                <select className="form-select tck-select" value={filterSuivi} onChange={(e) => setFilterSuivi(e.target.value)} aria-label="Filtrer par suivi">
                  <option value="">Tous les suivis</option>
                  <option value="EN_RETARD">En retard ({ticketsEnRetard})</option>
                  <option value="NON_ASSIGNES">Non assignés ({ticketsNonAssignes})</option>
                </select>
              </div>
            </div>
          )}
          <div className="col-12 col-md-1 d-grid">
            <Button variant="light" className="tck-reset-btn" onClick={handleResetFilters} title="Réinitialiser" aria-label="Réinitialiser les filtres">
              <FaTimes aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {/* Tableau */}
      <div className="tck-table-card rounded-3 p-3">
        {error && (
          <Alert variant="danger" className="tck-alert mb-3">
            <FaTimes className="me-2" /> {error}
          </Alert>
        )}

        {loading ? (
          <div className="d-flex justify-content-center align-items-center py-5">
            <Spinner animation="border" className="tck-spinner" />
            <span className="ms-3 text-muted">Chargement des tickets...</span>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={filteredTickets}
            customStyles={tableCustomStyles}
            persistTableHead
            pagination
            paginationComponentOptions={paginationOptions}
            highlightOnHover
            pointerOnHover
            responsive
            expandableRows
            expandableRowExpanded={(row) => row.idTicket === lien.ticketId}
            expandableRowsComponent={ExpandableComments}
            expandableRowIcon={<span className="tck-expand-icon"><FaArrowRight size={12} /><FaCommentDots size={12} className="tck-expand-icon__comments" /></span>}
            expandableRowCollapsedIcon={<span className="tck-expand-icon tck-expand-icon--open"><FaArrowRight size={12} className="tck-expand-icon__arrow" /><FaCommentDots size={12} className="tck-expand-icon__comments" /></span>}
            noDataComponent={
              <div className="tck-empty py-5 text-center">
                <div className="tck-empty-icon" aria-hidden="true">
                  <FaTicketAlt size={36} />
                </div>
                <div className="tck-empty-title fw-bold mb-1">Aucun ticket trouvé</div>
                <div className="tck-empty-text text-muted">Essayez avec d'autres filtres.</div>
              </div>
            }
          />
        )}
      </div>

      {/* Modals */}
      <TicketModal
        show={showModal.show}
        onClose={handleCloseModal}
        type={showModal.type}
        ticketData={showModal.data}
        onSaveSuccess={handleSaveSuccess}
        onError={handleSaveError}
      />

      <TicketDetailsModal
        show={showDetailsModal.show}
        handleClose={handleCloseDetails}
        ticketId={showDetailsModal.ticketId}
      />

      <CloseTicketModal
        show={showCloseModal.show}
        ticketId={showCloseModal.ticketId}
        onClose={handleCloseClose}
        onSuccess={fetchTickets}
      />

      {assignTicketData && (
        <AssignTicketModal
          ticket={assignTicketData}
          onClose={handleCloseAssign}
          onSuccess={fetchTickets}
        />
      )}

      {/* Confirmation suppression */}
      <AppModal
        show={deleteId !== null}
        onClose={() => setDeleteId(null)}
        hideHeader
        size="sm"
        closeOnBackdrop
        ariaLabel="Confirmer la suppression"
        contentClassName="tck-confirm-card"
        bodyClassName="tck-confirm-body"
      >
        <div className="tck-confirm-icon" aria-hidden="true"><FaTimes /></div>
        <h5 className="fw-bold mb-2">Confirmer la suppression</h5>
        <p className="text-muted mb-4">Voulez-vous vraiment supprimer ce ticket ? Cette action est irréversible.</p>
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="add-modal-cancel-btn" onClick={() => setDeleteId(null)} disabled={processing}>Annuler</button>
          <button type="button" className="btn-pill btn-pill-danger" onClick={handleDeleteConfirmed} disabled={processing}>
            {processing ? 'Suppression...' : 'Supprimer'}
          </button>
        </div>
      </AppModal>
    </div>
  );
};

export default TicketList;
