import React, { useState, useEffect, useCallback, memo } from 'react';
import { createTicket, updateTicket, fetchAllUsers, fetchAllMateriels, fetchTechnicians } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { notify } from '../../utils/swal';
import Select from 'react-select';
import {
    FaTicketAlt, FaUser, FaHdd, FaSave, FaInfoCircle,
    FaTag, FaCommentAlt, FaQrcode, FaCheckCircle, FaShieldAlt,
    FaUserPlus, FaUserCircle, FaIdBadge
} from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import SearchableSelect from '../../components/SearchableSelect/SearchableSelect';
import { TYPE_CONFIG, SOUS_TYPE_CONFIG, valeurTypeSousType, lireTypeSousType } from '../Interventions/interventionConfig';
import { OPTIONS_TYPE_TICKET } from './ticketConfig';
import './Tickets.css';

const FormItem = memo(({ label, name, type = 'text', options = [], formData, handleChange, disabled = false, required = false }) => {
    const getIcon = () => {
        switch(name) {
            case 'idTicket': return <FaTicketAlt />;
            case 'numeroTicket': return <FaQrcode />;
            case 'description': return <FaCommentAlt />;
            case 'statut': return <FaCheckCircle />;
            case 'priorite': return <FaShieldAlt />;
            case 'idMateriels': return <FaHdd />;
            case 'idDemandeur': return <FaUser />;
            case 'idAssigne': return <FaUserPlus />;
            case 'nomDemandeur': return <FaUserCircle />;
            case 'nomAssigne': return <FaUserCircle />;
            default: return <FaIdBadge />;
        }
    };

    const renderInput = () => {
        if (type === 'select') {
            return (
                <select name={name} value={formData[name] || ''} onChange={handleChange} className="add-modal-select" disabled={disabled} required={required}>
                    <option value="">Sélectionner...</option>
                    {options.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                </select>
            );
        }

        if (type === 'searchable-select') {
            const reactSelectOptions = options.map(opt => ({ value: opt.value, label: opt.label }));
            const selectedOption = reactSelectOptions.find(opt => String(opt.value) === String(formData[name] || ''));
            return (
                <Select
                    name={name}
                    value={selectedOption || null}
                    onChange={selected => handleChange({ target: { name, value: selected ? selected.value : '' } })}
                    options={reactSelectOptions}
                    placeholder="Sélectionner..."
                    isClearable
                    isDisabled={disabled}
                    classNamePrefix="react-select"
                    styles={{
                        control: (provided) => ({
                            ...provided,
                            minHeight: '42px',
                            border: '1px solid var(--color-border)',
                            borderRadius: '10px',
                            fontSize: '0.9rem',
                            boxShadow: 'none',
                            '&:hover': { borderColor: 'var(--color-primary)' },
                        }),
                        menu: (provided) => ({
                            ...provided,
                            borderRadius: '10px',
                            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                        }),
                        placeholder: (provided) => ({
                            ...provided,
                            color: 'var(--color-text-muted)',
                        }),
                    }}
                />
            );
        }

        if (type === 'textarea') {
            // Texte déjà présent (« Écran ECR-12 : ») : on écrit à la suite, pas devant
            const curseurALaFin = (e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length);
            return (
                <textarea name={name} value={formData[name] || ''} onChange={handleChange} onFocus={curseurALaFin} className="add-modal-textarea" placeholder={`Entrez ${label.toLowerCase()}`} rows={3} />
            );
        }

        if (type === 'checkbox') {
            return (
                <div className="add-modal-checkbox-wrapper">
                    <input type="checkbox" name={name} checked={formData[name] || false} onChange={handleChange} className="add-modal-checkbox" />
                    <span className="add-modal-checkbox-label">{label}</span>
                </div>
            );
        }

        return (
            <input type={type} name={name} value={formData[name] || ''} onChange={handleChange} className="add-modal-input" placeholder={`Entrez ${label.toLowerCase()}`} required={required} />
        );
    };

    if (type === 'checkbox') {
        return renderInput();
    }

    return (
        <div className="add-modal-form-group">
            <label className="add-modal-label">
                {getIcon()} {label}
                {required && <span className="tck-required">*</span>}
            </label>
            {renderInput()}
        </div>
    );
});

const libelleDemandeur = ({ materiel }) =>
    ` Matricule N° ${materiel?.id_n || 'Inconnu'} : ${materiel?.utilisateur || 'N/A'} (${materiel?.local?.nom_local || 'N/A'})`;

// ticketData : ticket à modifier (type 'edit'), ou valeurs de départ d'un nouveau
// ticket (type 'add', idMateriels seulement).
const TicketModal = ({ show, onClose, type, ticketData, onSaveSuccess, onError }) => {
    const { user } = useAuth();
    const isRestrictedUser = user?.role === 'USER';

    const [materielsList, setMaterielsList] = useState([]);
    const [usersList, setUsersList] = useState([]);
    const [usersItList, setUsersItList] = useState([]);
    const [loading, setLoading] = useState(true);

    // titre : affiché seulement (ancien ticket sans type) ; le serveur le calcule
    // à partir du type et du sous-type.
    const [formData, setFormData] = useState({
        idTicket: null,
        numeroTicket: '',
        titre: '',
        type: '',
        sous_type: '',
        description: '',
        statut: 'NOUVEAU',
        priorite: 'MOYENNE',
        idMateriels: '',
        idDemandeur: '',
        idAssigne: '',
        nomDemandeur: '',
        nomAssigne: '',
    });

    const showNotification = (message, type = 'success') => {
        notify(message, type);
    };

    useEffect(() => {
        if (!show) return;

        const loadData = async () => {
            // Chaque source est chargée indépendamment : l'échec de l'une (ex: 403 sur
            // /users pour un rôle USER) ne doit pas empêcher les autres de s'afficher.
            const [materielsResult, techniciansResult, usersResult] = await Promise.allSettled([
                fetchAllMateriels(),
                isRestrictedUser ? Promise.resolve([]) : fetchTechnicians(),
                isRestrictedUser ? Promise.resolve(null) : fetchAllUsers(),
            ]);

            if (materielsResult.status === 'fulfilled') {
                const materielsData = materielsResult.value;
                const formattedMateriels = materielsData.map(item => ({
                    id_materiels: item.id_materiels,
                    id_n_proprietaire: item.id_n,
                    nom_materiel: ` Laptops : ${item.caracteristiques || 'N/A'}`,
                }));
                setMaterielsList(formattedMateriels);

                // Un rôle USER n'a pas accès à /api/users : le backend limite déjà
                // /materiels_all à son propre matériel, on s'en sert pour verrouiller
                // le champ Demandeur sur lui-même.
                if (isRestrictedUser) {
                    const own = materielsData[0];
                    if (own) {
                        const selfEntry = {
                            id_n: own.id_n,
                            nom_full: ` Matricule N° ${own.id_n || 'Inconnu'} : ${own.utilisateur || 'N/A'} (${own.nom_local || 'N/A'})`,
                        };
                        setUsersList([selfEntry]);
                        if (type === 'add') {
                            // Un seul matériel possédé : on le présélectionne directement,
                            // inutile de faire cliquer sur un dropdown à une seule option.
                            const ownMateriel = formattedMateriels.length === 1 ? formattedMateriels[0] : null;
                            setFormData(prev => ({
                                ...prev,
                                idDemandeur: String(selfEntry.id_n),
                                nomDemandeur: selfEntry.nom_full,
                                ...(ownMateriel && { idMateriels: String(ownMateriel.id_materiels) }),
                            }));
                        }
                    }
                } else if (type === 'add' && ticketData?.idMateriels && usersResult.status === 'fulfilled') {
                    // Ticket ouvert depuis la fiche d'un poste : le demandeur proposé est son utilisateur
                    const poste = materielsData.find(m => m.id_materiels === ticketData.idMateriels);
                    const proprietaire = poste?.id_n && usersResult.value.find(u => u.id_n === poste.id_n);
                    if (proprietaire) {
                        setFormData(prev => ({ ...prev, idDemandeur: String(proprietaire.id_n), nomDemandeur: libelleDemandeur(proprietaire) }));
                    }
                }
            } else {
                console.error("Erreur lors du chargement du matériel:", materielsResult.reason);
                showNotification("Erreur lors du chargement du matériel.", 'error');
            }

            if (techniciansResult.status === 'fulfilled') {
                const itData = techniciansResult.value;
                const uniqueItUsers = Array.from(new Map(itData.map(item => [
                    item.id_n,
                    {
                        id_n: item.id_n,
                        nom_complet: `${item.utilisateur || 'N/A'}`,
                        equipe: item.equipe || 'N/A',
                        nom_avec_matricule: `N° ${item.id_n || 'Inconnu'} : ${item.utilisateur || 'N/A'} Info (${item.nom_local || 'N/A'})`
                    }
                ])).values());
                setUsersItList(uniqueItUsers);
            } else {
                console.error("Erreur lors du chargement des techniciens:", techniciansResult.reason);
                showNotification("Erreur lors du chargement des techniciens.", 'error');
            }

            if (!isRestrictedUser) {
                if (usersResult.status === 'fulfilled') {
                    const formattedUsers = usersResult.value.map(item => ({
                        id_n: item.id_n,
                        id_user: item.id_user,
                        nom_full: libelleDemandeur(item),
                    }));
                    setUsersList(formattedUsers);
                } else {
                    console.error("Erreur lors du chargement des demandeurs:", usersResult.reason);
                    showNotification("Erreur lors du chargement des demandeurs.", 'error');
                }
            }

            setLoading(false);
        };

        loadData();

        if (type === 'edit' && ticketData) {
            setFormData({
                idTicket: ticketData.idTicket,
                numeroTicket: ticketData.numeroTicket || '',
                titre: ticketData.titre || '',
                type: ticketData.type || '',
                sous_type: ticketData.sous_type || '',
                description: ticketData.description || '',
                statut: ticketData.statut || 'NOUVEAU',
                priorite: ticketData.priorite || 'MOYENNE',
                idMateriels: ticketData.idMateriels?.toString() || '',
                idDemandeur: ticketData.idDemandeur?.toString() || '',
                idAssigne: ticketData.idAssigne?.toString() || '',
                nomDemandeur: ticketData.nomDemandeur || '',
                nomAssigne: ticketData.nomAssigne || '',
            });
        } else if (type === 'add') {
            setFormData({
                idTicket: null,
                numeroTicket: '',
                titre: '',
                type: '',
                sous_type: '',
                description: ticketData?.description || '',
                statut: 'NOUVEAU',
                priorite: 'MOYENNE',
                idMateriels: ticketData?.idMateriels?.toString() || '',
                idDemandeur: '',
                idAssigne: '',
                nomDemandeur: '',
                nomAssigne: '',
            });
        }
    }, [show, type, ticketData, isRestrictedUser]);

    const handleChange = useCallback((e) => {
        const { name, value } = e.target;

        if (name === 'idDemandeur') {
            const selectedUser = usersList.find(user => String(user.id_n) === value);
            setFormData(prev => ({
                ...prev,
                idDemandeur: value,
                nomDemandeur: selectedUser ? selectedUser.nom_full : '',
            }));
            return;
        }

        if (name === 'idAssigne') {
            const selectedTech = usersItList.find(tech => String(tech.id_n) === value);
            setFormData(prev => ({
                ...prev,
                idAssigne: value === "" ? null : parseInt(value, 10),
                nomAssigne: selectedTech ? `${selectedTech.nom_avec_matricule} (${selectedTech.equipe})` : '',
            }));
            return;
        }

        setFormData(prev => ({
            ...prev,
            [name]: value
        }));
    }, [usersList, usersItList]);

    // Liste unique Type + Sous-type, comme le formulaire d'intervention
    const choisirType = useCallback((valeur) => {
        setFormData(prev => ({ ...prev, ...lireTypeSousType(valeur) }));
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();

        try {
            const {
                idTicket, idMateriels, idDemandeur, idAssigne, description, statut, priorite, nomDemandeur, nomAssigne
            } = formData;

            if (!idMateriels || !idDemandeur) {
                throw new Error("Le matériel et le demandeur sont obligatoires.");
            }
            // Dépannage / Installation / Assistance : sous-type obligatoire
            if (!valeurTypeSousType(formData.type, formData.sous_type)) {
                throw new Error("Le type est obligatoire.");
            }
            const typeTicket = { type: formData.type, sous_type: formData.sous_type || null };

            // Statut, priorité et assignation sont gérés par la DSI : un USER ne les
            // envoie jamais, et ne modifie ensuite que le type et la description.
            const dataToSubmit = isRestrictedUser ? {
                ...typeTicket,
                description,
                ...(type !== 'edit' && {
                    idMateriels: parseInt(idMateriels, 10),
                    idDemandeur: parseInt(idDemandeur, 10),
                    nomDemandeur: nomDemandeur || "",
                }),
            } : {
                idMateriels: parseInt(idMateriels, 10),
                idDemandeur: parseInt(idDemandeur, 10),
                idAssigne: idAssigne ? parseInt(idAssigne, 10) : null,
                ...typeTicket,
                description,
                statut: statut || "NOUVEAU",
                priorite: priorite || "MOYENNE",
                nomDemandeur: nomDemandeur || "",
                nomAssigne: nomAssigne || "",
            };

            if (type === 'edit') {
                await updateTicket(idTicket, dataToSubmit);
            } else {
                await createTicket(dataToSubmit);
            }

            showNotification("Ticket sauvegardé avec succès !", 'success');
            onClose();
            if (onSaveSuccess) onSaveSuccess(type);
        } catch (error) {
            console.error("Erreur lors de la soumission :", error.message);
            showNotification(`Erreur: ${error.message}`, 'error');
            if (onError) onError(error);
        }
    };

    if (!show) return null;

    if (loading) return <div className="add-modal-loading">Chargement...</div>;

    // RESOLU passe par la clôture (CloseTicketModal), qui exige une solution
    const statutOptions = [
        { value: 'NOUVEAU', label: 'NOUVEAU' },
        { value: 'EN_COURS', label: 'EN_COURS' },
    ];

    const prioriteOptions = [
        { value: 'BASSE', label: 'BASSE' },
        { value: 'MOYENNE', label: 'MOYENNE' },
        { value: 'HAUTE', label: 'HAUTE' },
        { value: 'URGENTE', label: 'URGENTE' },
    ];

    const sousTypes = SOUS_TYPE_CONFIG[formData.type];
    const sousTypeChoisi = sousTypes?.[formData.sous_type];
    const placeholderType = sousTypes && !sousTypeChoisi
        ? `${TYPE_CONFIG[formData.type].label} · précisez le sous-type...`
        : 'Choisir un type...';
    // Ancien ticket sans type : son titre libre est rappelé sous la liste
    const ancienTitre = type === 'edit' && !formData.type && formData.titre;

    return (
        <AppModal
            show={show}
            onClose={onClose}
            as="form"
            onSubmit={handleSubmit}
            closeOnBackdrop
            icon={<FaTicketAlt />}
            title={type === 'add' ? 'Nouveau Ticket' : `Modifier Ticket #${formData.idTicket}`}
            subtitle={type === 'add' ? 'Remplissez les informations ci-dessous' : 'Modifiez les champs du ticket'}
            contentClassName="tck-modal"
            footer={
                <>
                    <button type="button" onClick={onClose} className="add-modal-cancel-btn">
                        Annuler
                    </button>
                    <button type="submit" className="add-modal-submit-btn">
                        <FaSave aria-hidden="true" /> Sauvegarder
                    </button>
                </>
            }
        >
            <div className="tck-modal-info">
                <FaInfoCircle className="tck-modal-info__icon" aria-hidden="true" />
                <span className="tck-modal-info__text">
                    Les champs marqués d'un <span className="tck-required">*</span> sont obligatoires
                </span>
            </div>

            {formData.numeroTicket && (
                <div className="tck-modal-section">
                    <div className="add-modal-form-group">
                        <span className="add-modal-label">
                            <FaTicketAlt aria-hidden="true" /> N° Ticket
                        </span>
                        <span className="tck-readonly-value">
                            {formData.numeroTicket}
                        </span>
                    </div>
                </div>
            )}

            <div className="add-modal-form-grid tck-form-grid">
                <div className="add-modal-form-group">
                    <span className="add-modal-label" id="tck-type-label">
                        <FaTag aria-hidden="true" /> Type
                        <span className="tck-required">*</span>
                    </span>
                    <SearchableSelect value={valeurTypeSousType(formData.type, formData.sous_type)} onChange={choisirType}
                        options={OPTIONS_TYPE_TICKET} placeholder={placeholderType} variant="filter" allowEmpty={false}
                        ariaLabelledBy="tck-type-label" searchPlaceholder="Rechercher : wifi, imprimante, Office..." />
                    {sousTypeChoisi && <small className="tck-type-hint">{sousTypeChoisi.exemples}</small>}
                    {ancienTitre && <small className="tck-type-hint">Titre actuel : {formData.titre}</small>}
                </div>
                <FormItem label="Description" name="description" type="textarea" formData={formData} handleChange={handleChange} required />
                <FormItem label="Demandeur" name="idDemandeur" type="searchable-select"
                    options={usersList.map(u => ({ value: u.id_n, label: u.nom_full }))}
                    formData={formData}
                    handleChange={handleChange}
                    disabled={isRestrictedUser}
                    required
                />
                <FormItem label="Matériel concerné" name="idMateriels" type="searchable-select"
                    options={materielsList
                        .filter(m => String(m.id_n_proprietaire) === String(formData.idDemandeur))
                        .map(m => ({ value: m.id_materiels, label: m.nom_materiel }))}
                    formData={formData} handleChange={handleChange}
                    disabled={isRestrictedUser && (type === 'edit' || materielsList.length === 1)}
                    required />
                {/* Assignation, statut et priorité sont gérés par la DSI après la création
                    (AssignTicketModal) : un ticket USER est créé NOUVEAU, priorité MOYENNE */}
                {!isRestrictedUser && (
                    <>
                        <FormItem label="Assigné à (DSI)" name="idAssigne" type="searchable-select"
                            options={usersItList.map(t => ({ value: t.id_n, label: t.nom_avec_matricule }))}
                            formData={formData} handleChange={handleChange} />
                        <FormItem label="Statut" name="statut" type="select" options={statutOptions} formData={formData} handleChange={handleChange} />
                        <FormItem label="Priorité" name="priorite" type="select" options={prioriteOptions} formData={formData} handleChange={handleChange} />
                    </>
                )}
            </div>
        </AppModal>
    );
};

export default TicketModal;