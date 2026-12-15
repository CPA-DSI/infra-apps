import React, { useState } from 'react';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { notify } from '../../utils/swal';

/**
 * Mot de passe masqué, demandé au serveur au clic sur « Afficher » : les listes ne le
 * contiennent pas et chaque consultation est enregistrée dans un journal. Masquer
 * l'oublie ; le réafficher est une nouvelle consultation.
 *
 * - existe : un mot de passe est enregistré (sinon « N/A »)
 * - charger : () => Promise<string>
 */
const MotDePasseMasque = ({ label, existe, charger, valueClassName, toggleClassName }) => {
    const [valeur, setValeur] = useState(null);
    const [chargement, setChargement] = useState(false);

    const basculer = async () => {
        if (valeur !== null) {
            setValeur(null);
            return;
        }
        setChargement(true);
        try {
            setValeur(await charger());
        } catch (error) {
            notify(error.message, 'error');
        } finally {
            setChargement(false);
        }
    };

    if (!existe) return <span className={valueClassName}>N/A</span>;

    const visible = valeur !== null;
    return (
        <>
            <span className={valueClassName}>{visible ? valeur : '••••••••'}</span>
            <button
                type="button"
                className={toggleClassName}
                onClick={basculer}
                disabled={chargement}
                title={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe (consultation enregistrée)'}
                aria-label={visible ? `Masquer : ${label}` : `Afficher : ${label}`}
            >
                {visible ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
            </button>
        </>
    );
};

export default MotDePasseMasque;
