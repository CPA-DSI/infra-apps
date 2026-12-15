import React, { useId } from 'react';

/**
 * Saisie d'un mot de passe dont le formulaire ne connaît pas la valeur actuelle.
 * Valeur transmise à l'API : '' = inchangé, null = supprimé, sinon nouveau mot de passe.
 */
const ChampMotDePasse = ({ label, icon, name, value, existe = false, onChange, disabled = false }) => {
    const id = useId();
    const supprime = value === null;

    return (
        <div className="add-modal-form-group">
            <label className="add-modal-label" htmlFor={id}>{icon} {label}</label>
            <input
                id={id}
                type="text"
                name={name}
                className="add-modal-input"
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value)}
                placeholder={existe ? 'Laisser vide pour ne pas le changer' : `Entrez ${label.toLowerCase()}`}
                disabled={disabled || supprime}
                autoComplete="off"
            />
            {existe && (
                <label className="form-text d-flex align-items-center gap-2">
                    <input
                        type="checkbox"
                        checked={supprime}
                        onChange={(e) => onChange(e.target.checked ? null : '')}
                        disabled={disabled}
                        aria-label={`Supprimer : ${label}`}
                    />
                    Supprimer le mot de passe enregistré
                </label>
            )}
        </div>
    );
};

export default ChampMotDePasse;
