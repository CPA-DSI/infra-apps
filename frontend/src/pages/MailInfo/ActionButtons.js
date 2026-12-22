import React from 'react';
import { FaEye, FaEdit, FaBan, FaCheckCircle, FaTrash } from 'react-icons/fa';

// handleDelete absent (pas le droit users:delete) : pas de bouton Supprimer.
// Il n'est proposé que pour un compte sans fiche matériel (« N/A ») : sinon le
// serveur refuse (409), la fiche se supprime depuis la page Matériels.
const ActionButtons = React.memo(({ row, handleView, handleEdit, handleToggleStatus, handleDelete }) => {
    const isActive = row.is_active !== false;
    const toggleLabel = isActive ? 'Désactiver' : 'Activer';
    const peutSupprimer = typeof handleDelete === 'function' && !row.materiel;
    return (
        <div className="d-flex gap-2" role="group" aria-label="Actions">
            <button type="button" className="btn-icon btn-icon--info" onClick={() => handleView(row)} title="Voir les détails" aria-label="Voir les détails">
                <FaEye size={12} aria-hidden="true" />
            </button>
            <button type="button" className="btn-icon btn-icon--warning" onClick={() => handleEdit(row)} title="Modifier" aria-label="Modifier">
                <FaEdit size={12} aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${isActive ? 'btn-icon--warning' : 'btn-icon--success'}`} onClick={() => handleToggleStatus(row, !isActive)} title={toggleLabel} aria-label={toggleLabel}>
                {isActive ? <FaBan size={12} aria-hidden="true" /> : <FaCheckCircle size={12} aria-hidden="true" />}
            </button>
            {peutSupprimer && (
                <button type="button" className="btn-icon btn-icon--danger" onClick={() => handleDelete(row)} title="Supprimer le compte" aria-label="Supprimer le compte">
                    <FaTrash size={12} aria-hidden="true" />
                </button>
            )}
        </div>
    );
});

export default ActionButtons;
