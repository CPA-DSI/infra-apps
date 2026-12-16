import React, { useState, useEffect, useMemo } from 'react';
import { Spinner, Alert } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';
import { getTicketById, fetchAllMaterielsIt } from '../../services/api';
import AppModal from '../../components/AppModal/AppModal';
import { useAuth } from '../../contexts/AuthContext';
import { hasPermission, PERMISSIONS } from '../../config/api';
import { toneClass } from '../../utils/tones';
import { formatDuree } from '../../utils/duree';
import { STATUS_CONFIG, PRIORITY_CONFIG } from './ticketConfig';
import { etatDelai } from '../../utils/delais';
import './Tickets.css';
import {
    FaTicketAlt, FaCalendarAlt, FaUser, FaLaptop,
    FaArrowRight, FaTimes, FaInfoCircle, FaCheckCircle,
    FaLock, FaSyncAlt, FaTools
} from 'react-icons/fa';

const TicketDetailsModal = ({ show, handleClose, ticketId }) => {
    const [materiels, setMateriels] = useState([]);
    const [ticket, setTicket] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const navigate = useNavigate();
    const { user } = useAuth();
    const peutSaisirIntervention = hasPermission(user?.role, PERMISSIONS.INTERVENTIONS_WRITE);

    const ajouterIntervention = () => {
        handleClose();
        navigate('/HistoriqueInterventions', {
            state: { nouvelleIntervention: { id_ticket: String(ticket.idTicket), id_materiels: ticket.idMateriels ? String(ticket.idMateriels) : '' } },
        });
    };

    // Fonction pour récupérer la liste des matériels
    const getMateriels = async () => {
        try {
            const data = await fetchAllMaterielsIt();
            setMateriels(data);
        } catch (err) {
            setError(err.message);
        }
    };

    useEffect(() => {
        getMateriels();
    }, []);

    useMemo(() => {
        const map = new Map();
        materiels.forEach(item => {
            map.set(item.id_n, item);
        });
        return map;
    }, [materiels]);

    const fetchTicketData = async (id) => {
        setLoading(true);
        setError(null);
        try {
            const data = await getTicketById(id);
            const mappedData = {
                ...data,
                id_n: data.idTicket,
            };
            setTicket(mappedData);
        } catch (err) {
            setError("Erreur lors de la récupération du ticket.");
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (show && ticketId) {
            fetchTicketData(ticketId);
        }
    }, [show, ticketId]);

    const statutConfig = ticket ? (STATUS_CONFIG[ticket.statut] || STATUS_CONFIG.NOUVEAU) : STATUS_CONFIG.NOUVEAU;
    const prioriteConfig = ticket ? (PRIORITY_CONFIG[ticket.priorite] || PRIORITY_CONFIG.MOYENNE) : PRIORITY_CONFIG.MOYENNE;
    // Délai cible : suivi interne, affiché à la DSI seulement
    const delai = ticket && hasPermission(user?.role, PERMISSIONS.TICKETS_CLOSE) ? etatDelai(ticket) : null;
    const StatusIcon = statutConfig.icon;
    const PriorityIcon = prioriteConfig.icon;
    const hasFermeture = ticket && ticket.fermeture && Object.keys(ticket.fermeture).length > 0;

    return (
        <AppModal
            show={show}
            onClose={handleClose}
            closeOnBackdrop
            icon={<FaTicketAlt />}
            title={`Ticket #${ticket?.idTicket || ticketId}`}
            subtitle={ticket?.titre}
            contentClassName="tck-modal tck-modal--dark"
            footer={
                <>
                    {peutSaisirIntervention && ticket && (
                        <button type="button" onClick={ajouterIntervention} className="add-modal-submit-btn">
                            <FaTools className="tck-btn-icon" aria-hidden="true" /> Ajouter une intervention
                        </button>
                    )}
                    <button type="button" onClick={handleClose} className="add-modal-cancel-btn">
                        <FaTimes className="tck-btn-icon" aria-hidden="true" /> Fermer
                    </button>
                </>
            }
        >
            {loading && (
                <div className="tck-loading-inline tck-loading-inline--lg">
                    <Spinner animation="border" size="sm" />
                    <span>Chargement des détails...</span>
                </div>
            )}

            {error && (
                <Alert variant="danger" className="mb-3">
                    {error}
                </Alert>
            )}

            {!loading && !error && ticket && (
                <>
                    <div className="tck-details-badges">
                        <span className={`tck-status-badge tone-chip ${toneClass(statutConfig.tone)}`}>
                            <StatusIcon size={12} className="tck-badge-icon" aria-hidden="true" /> {statutConfig.label}
                        </span>
                        <span className={`tck-priority-badge tone-chip ${toneClass(prioriteConfig.tone)}`}>
                            <PriorityIcon size={12} className="tck-badge-icon" aria-hidden="true" /> {prioriteConfig.label}
                        </span>
                        {delai && (
                            <span
                                className={`tck-priority-badge tone-chip ${toneClass(delai.tone)}`}
                                title={`À résoudre avant le ${new Date(ticket.dateLimite).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`}
                            >
                                {delai.texte}
                            </span>
                        )}
                    </div>

                    <div className="tck-details-dates">
                        <span className="tck-discussion-subtitle">
                            <FaCalendarAlt size={11} className="tck-badge-icon" aria-hidden="true" /> Créé le {new Date(ticket.dateCreation).toLocaleDateString('fr-FR')}
                        </span>
                        {ticket.dateMaj && (
                            <span className="tck-discussion-subtitle">
                                <FaSyncAlt size={11} className="tck-badge-icon" aria-hidden="true" /> Maj: {new Date(ticket.dateMaj).toLocaleDateString('fr-FR')}
                            </span>
                        )}
                    </div>

                    <div className="tck-details-cards">
                        <div className="tck-info-card">
                            <div className="tck-info-icon" aria-hidden="true"><FaUser size={16} /></div>
                            <div className="tck-info-content">
                                <span className="tck-info-label">Demandeur</span>
                                <span className="tck-info-value">{ticket.nomDemandeurFormate || ticket.nomDemandeur || ticket.demandeur?.email_1 || 'Inconnu'}</span>
                            </div>
                        </div>

                        <div className="tck-info-card">
                            <div className="tck-info-icon" aria-hidden="true"><FaLaptop size={16} /></div>
                            <div className="tck-info-content">
                                <span className="tck-info-label">Matériel</span>
                                <span className="tck-info-value">{ticket.materiels?.nom_materiel || ticket.materiels?.caracteristiques || `ID: ${ticket.idMateriels}`}</span>
                            </div>
                        </div>

                        {ticket.assigneA && (
                            <div className="tck-info-card">
                                <div className="tck-info-icon" aria-hidden="true"><FaArrowRight size={16} /></div>
                                <div className="tck-info-content">
                                    <span className="tck-info-label">Assigné à</span>
                                    <span className="tck-info-value">{ticket.nomAssigneFormate || ticket.nomAssigne || ticket.assigneA?.email_1 || 'Non assigné'}</span>
                                </div>
                            </div>
                        )}

                        {hasFermeture && (
                            <div className="tck-info-card tck-info-card--success">
                                <div className="tck-info-icon" aria-hidden="true"><FaLock size={16} /></div>
                                <div className="tck-info-content">
                                    <span className="tck-info-label">Fermé le</span>
                                    <span className="tck-info-value">{new Date(ticket.fermeture.dateFermeture).toLocaleDateString('fr-FR')}</span>
                                </div>
                            </div>
                        )}
                    </div>

                    {ticket.description && (
                        <div className="tck-info-card tck-info-card--block">
                            <div className="tck-info-card__head">
                                <div className="tck-info-icon" aria-hidden="true"><FaInfoCircle size={16} /></div>
                                <span className="tck-info-label">Description</span>
                            </div>
                            <p className="tck-info-text">{ticket.description}</p>
                        </div>
                    )}

                    {hasFermeture && ticket.fermeture.solution && (
                        <div className="tck-info-card tck-info-card--block tck-info-card--success">
                            <div className="tck-info-card__head">
                                <div className="tck-info-icon" aria-hidden="true"><FaCheckCircle size={16} /></div>
                                <span className="tck-info-label">Solution</span>
                            </div>
                            <p className="tck-info-text tck-info-text--strong">{ticket.fermeture.solution}</p>
                            {ticket.fermeture.motif && (
                                <p className="tck-info-note">
                                    <strong>Motif:</strong> {ticket.fermeture.motif}
                                </p>
                            )}
                            {ticket.fermeture.dureeResolution && (
                                <p className="tck-info-note tck-info-note--tight">
                                    <strong>Durée de résolution:</strong> {formatDuree(ticket.fermeture.dureeResolution)}
                                </p>
                            )}
                        </div>
                    )}
                </>
            )}
        </AppModal>
    );
};

export default TicketDetailsModal;