import React, { useEffect, useState } from 'react';
import { FaHistory } from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import { fetchConsultationsMotsDePasse } from '../../services/api';

const LIBELLES_TYPE = {
    BOITE_MAIL: 'Boîte mail',
    PC_LOCAL: 'PC, session locale',
    PC_ADMIN: 'PC, administrateur',
};

// Qui a affiché quel mot de passe (boîtes mail et PC), et quand.
const JournalConsultationsModal = ({ onClose }) => {
    const [lignes, setLignes] = useState(null);
    const [erreur, setErreur] = useState(null);

    useEffect(() => {
        let annule = false;
        fetchConsultationsMotsDePasse()
            .then((data) => { if (!annule) setLignes(data); })
            .catch((error) => { if (!annule) setErreur(error.message); });
        return () => { annule = true; };
    }, []);

    return (
        <AppModal
            show
            onClose={onClose}
            icon={<FaHistory />}
            title="Mots de passe consultés"
            subtitle="200 dernières consultations (boîtes mail et PC)"
            footer={<button type="button" onClick={onClose} className="add-modal-cancel-btn">Fermer</button>}
        >
            {erreur && <div role="alert" className="text-danger">{erreur}</div>}
            {!erreur && !lignes && <div className="text-muted">Chargement...</div>}
            {lignes?.length === 0 && <div className="text-muted">Aucun mot de passe consulté.</div>}
            {lignes?.length > 0 && (
                <div className="table-responsive">
                    <table className="table table-sm">
                        <thead>
                            <tr><th>Date</th><th>Consulté par</th><th>Type</th><th>Adresse ou PC</th></tr>
                        </thead>
                        <tbody>
                            {lignes.map((l) => (
                                <tr key={l.id}>
                                    <td>{new Date(l.date_consultation).toLocaleString('fr-FR')}</td>
                                    <td>{l.nom_auteur}</td>
                                    <td>{LIBELLES_TYPE[l.type] || l.type}</td>
                                    <td>{l.cible}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </AppModal>
    );
};

export default JournalConsultationsModal;
