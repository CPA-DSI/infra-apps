import React, { useState, useEffect } from 'react';
import { FaUserPlus, FaInfoCircle, FaShieldAlt, FaCheckCircle } from 'react-icons/fa';
import { assignTicket, fetchTechnicians } from '../../services/api';
import { notify } from '../../utils/swal';
import AppModal from '../../components/AppModal/AppModal';
import { PRIORITY_CONFIG } from './ticketConfig';
import './Tickets.css';

const PRIORITES = ['BASSE', 'MOYENNE', 'HAUTE', 'URGENTE'];

/**
 * Prise en charge d'un ticket par la DSI (IT_ADMIN/DIRECTION) : technicien et
 * priorité. Sert aussi à réassigner un ticket ouvert. À monter à l'ouverture :
 * les champs partent des valeurs du ticket. technicienPropose : matricule choisi
 * d'avance pour un ticket sans technicien, s'il figure dans la liste.
 */
const AssignTicketModal = ({ ticket, technicienPropose, onClose, onSuccess }) => {
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [idAssigne, setIdAssigne] = useState(ticket.idAssigne ? String(ticket.idAssigne) : '');
  const [priorite, setPriorite] = useState(ticket.priorite || 'MOYENNE');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let actif = true;
    fetchTechnicians()
      .then((data) => {
        if (!actif) return;
        const liste = data.filter(t => t.id_n);
        setTechnicians(liste);
        if (liste.some(t => String(t.id_n) === String(technicienPropose))) {
          setIdAssigne(choisi => choisi || String(technicienPropose));
        }
      })
      .catch((err) => notify(`Erreur: ${err.message}`, 'error'))
      .finally(() => { if (actif) setLoading(false); });
    return () => { actif = false; };
  }, [technicienPropose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const tech = technicians.find(t => String(t.id_n) === idAssigne);
    if (!tech) {
      notify('Veuillez choisir un technicien.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await assignTicket(ticket.idTicket, {
        idAssigne: tech.id_n,
        nomAssigne: `N° ${tech.id_n} : ${tech.utilisateur || 'N/A'} (${tech.equipe || 'N/A'})`,
        priorite,
      });
      notify(`Ticket assigné à ${tech.utilisateur || `N° ${tech.id_n}`}.`, 'success');
      onClose();
      onSuccess?.();
    } catch (err) {
      notify(`Erreur: ${err.message}`, 'error');
      setSubmitting(false);
    }
  };

  return (
    <AppModal
      show
      onClose={onClose}
      as="form"
      onSubmit={handleSubmit}
      size="md"
      closeOnBackdrop
      icon={<FaUserPlus />}
      title={ticket.idAssigne ? 'Réassigner le ticket' : 'Prendre en charge le ticket'}
      subtitle={[ticket.numeroTicket, ticket.titre].filter(Boolean).join(' · ')}
      contentClassName="tck-modal"
      footer={
        <>
          <button type="button" onClick={onClose} className="add-modal-cancel-btn" disabled={submitting}>
            Annuler
          </button>
          <button type="submit" className="add-modal-submit-btn" disabled={submitting || loading || !idAssigne}>
            <FaCheckCircle aria-hidden="true" /> {submitting ? 'Enregistrement...' : 'Valider'}
          </button>
        </>
      }
    >
      {ticket.statut === 'NOUVEAU' && (
        <div className="tck-modal-info">
          <FaInfoCircle className="tck-modal-info__icon" aria-hidden="true" />
          <span className="tck-modal-info__text">Le ticket passera au statut « En cours ».</span>
        </div>
      )}

      <div className="add-modal-form-group">
        <label className="add-modal-label" htmlFor="tck-assign-technicien">
          <FaUserPlus aria-hidden="true" /> Technicien (DSI) <span className="tck-required">*</span>
        </label>
        <select id="tck-assign-technicien" className="add-modal-select" value={idAssigne}
          onChange={(e) => setIdAssigne(e.target.value)} disabled={loading || submitting} required>
          <option value="">{loading ? 'Chargement...' : 'Choisir un technicien...'}</option>
          {technicians.map(t => (
            <option key={t.id_n} value={t.id_n}>N° {t.id_n} : {t.utilisateur || 'N/A'}</option>
          ))}
        </select>
      </div>

      <div className="add-modal-form-group">
        <label className="add-modal-label" htmlFor="tck-assign-priorite">
          <FaShieldAlt aria-hidden="true" /> Priorité <span className="tck-required">*</span>
        </label>
        <select id="tck-assign-priorite" className="add-modal-select" value={priorite}
          onChange={(e) => setPriorite(e.target.value)} disabled={submitting} required>
          {PRIORITES.map(p => <option key={p} value={p}>{PRIORITY_CONFIG[p].label}</option>)}
        </select>
      </div>
    </AppModal>
  );
};

export default AssignTicketModal;
