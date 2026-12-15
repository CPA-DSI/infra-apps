// DetailsMailModal.js
import React, { useState } from 'react';
import { FaUser, FaUsers, FaMapMarkerAlt, FaCalendarAlt, FaHashtag, FaShieldAlt, FaEnvelope, FaLock, FaKey, FaEnvelopeOpenText, FaChevronDown, FaChevronUp, FaPlus, FaEdit } from 'react-icons/fa';
import { ROLES } from '../../config/api';
import { fetchMailPassword, resetUserPassword } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { MySwal, notify, swalButtons } from '../../utils/swal';
import { afficherMotDePasseGenere } from '../../utils/motsDePasseGeneres';
import AppModal from '../../components/AppModal/AppModal';
import MotDePasseMasque from '../../components/MotDePasse/MotDePasseMasque';
import '../../styles/DetailsSection.css';
import './MailModals.css';
import EditEmailModal from './EditEmailModal';

const formatDate = (date) => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
};

const getEmails = (user) => {
    if (!user?.emails || !Array.isArray(user.emails)) return [];
    return user.emails;
};

const getPrimaryEmail = (user) => {
    const emails = getEmails(user);
    if (emails.length === 0) return null;
    return emails.find(e => e.is_primary) || emails[0];
};

const getOtherEmails = (user) => {
    const emails = getEmails(user);
    if (emails.length === 0) return [];
    const primary = getPrimaryEmail(user);
    return emails.filter(e => e !== primary);
};

const getVerifiedCount = (user) => {
    const emails = getEmails(user);
    return emails.filter(e => e.is_verified).length;
};

const roleLabels = Object.fromEntries(
    Object.entries(ROLES).map(([value, { label }]) => [value, label])
);

function MailPasswordField({ label, email }) {
    return (
        <div className="add-modal-info-card">
            <div className="add-modal-info-icon" aria-hidden="true">
                <FaLock />
            </div>
            <div className="add-modal-info-content">
                <span className="add-modal-info-label">{label}</span>
                <span className="add-modal-info-value">
                    <MotDePasseMasque
                        label={label}
                        existe={email.a_pass_mail}
                        charger={() => fetchMailPassword(email.id_uEmail)}
                        valueClassName="mail-modal-password"
                        toggleClassName="mail-modal-password-toggle"
                    />
                </span>
            </div>
        </div>
    );
}

function InfoCard({ icon: Icon, label, value, badge }) {
    return (
        <div className="add-modal-info-card">
            <div className="add-modal-info-icon" aria-hidden="true">
                <Icon />
            </div>
            <div className="add-modal-info-content">
                <span className="add-modal-info-label">{label}</span>
                <span className="add-modal-info-value">
                    {value || 'N/A'}
                    {badge && (
                        <span className={`badge rounded-pill mail-modal-badge ${badge.className || ''}`}>
                            {badge.text}
                        </span>
                    )}
                </span>
            </div>
        </div>
    );
}

const SECTIONS = {
    user: {
        id: 'user',
        title: 'Informations Utilisateur',
        subtitle: '👤 Informations personnelles',
        icon: <FaUser />,
        style: { background: 'var(--gradient-primary-dark)', border: '1px solid rgba(79, 70, 229, 0.2)', boxShadow: '0 2px 8px rgba(79, 70, 229, 0.2)' }
    },
    account: {
        id: 'account',
        title: 'Compte Email',
        subtitle: '📧 Détails du compte',
        icon: <FaEnvelope />,
        style: { background: 'linear-gradient(135deg, #0EA5E9, #38BDF8)', border: '1px solid rgba(14, 165, 233, 0.2)', boxShadow: '0 2px 8px rgba(14, 165, 233, 0.2)' }
    },
    emails: {
        id: 'emails',
        title: 'Emails Configurés',
        subtitle: '📬 Adresses email',
        icon: <FaEnvelope />,
        style: { background: 'linear-gradient(135deg, var(--color-secondary), #A78BFA)', border: '1px solid rgba(139, 92, 246, 0.2)', boxShadow: '0 2px 8px rgba(139, 92, 246, 0.2)' }
    },
    security: {
        id: 'security',
        title: 'Sécurité & Mots de passe',
        subtitle: '🔒 Accès et mots de passe',
        icon: <FaLock />,
        style: { background: 'linear-gradient(135deg, var(--color-warning), #FBBF24)', border: '1px solid rgba(245, 158, 11, 0.2)', boxShadow: '0 2px 8px rgba(245, 158, 11, 0.2)' }
    }
};

function SectionHeader({ section }) {
    return (
        <div className="details-section-header" style={section.style}>
            <div className="section-icon-wrapper mail-modal-section-icon" aria-hidden="true">
                {section.icon}
            </div>
            <div className="d-flex flex-column">
                <h3 className="details-section-title mail-modal-section-title">
                    {section.title}
                </h3>
                <span className="mail-modal-section-subtitle">
                    {section.subtitle}
                </span>
            </div>
            <div className="ms-auto">
                <span className="section-badge">
                    {section.id}
                </span>
            </div>
        </div>
    );
}

function VerifiedPill({ verified }) {
    return (
        <span className={`mail-modal-pill ${verified ? 'mail-modal-pill--verified' : 'mail-modal-pill--unverified'}`}>
            {verified ? '✓ VÉRIFIÉ' : 'NON VÉRIFIÉ'}
        </span>
    );
}

function DetailsMailModal({ show, handleClose, mailData, onEmailAdded }) {
    const { user } = useAuth();
    const [resetEnCours, setResetEnCours] = useState(false);
    const [expandedEmails, setExpandedEmails] = useState(false);
    const [expandedPasswords, setExpandedPasswords] = useState(false);
    const [showAddEmailModal, setShowAddEmailModal] = useState(false);
    const [editingEmail, setEditingEmail] = useState(null);

    const reinitialiserMotDePasse = async () => {
        const email = getPrimaryEmail(mailData)?.email;
        const { isConfirmed } = await MySwal.fire({
            ...swalButtons('danger'),
            icon: 'warning',
            title: 'Réinitialiser le mot de passe ?',
            text: `Le mot de passe de connexion de ${mailData.materiel?.utilisateur || email} sera remplacé et ses sessions fermées. Le nouveau sera affiché une seule fois.`,
            showCancelButton: true,
            confirmButtonText: 'Oui, réinitialiser',
            cancelButtonText: 'Annuler',
        });
        if (!isConfirmed) return;

        setResetEnCours(true);
        try {
            const motDePasse = await resetUserPassword(mailData.id_user);
            await afficherMotDePasseGenere({ titre: 'Mot de passe réinitialisé', email, motDePasse });
        } catch (error) {
            notify(error.message, 'error');
        } finally {
            setResetEnCours(false);
        }
    };

    const handleEmailAdded = () => {
        if (onEmailAdded) {
            onEmailAdded();
        }
        setShowAddEmailModal(false);
        setEditingEmail(null);
    };

    if (!show || !mailData) return null;

    const emails = getEmails(mailData);
    const primaryEmail = getPrimaryEmail(mailData);
    const otherEmails = getOtherEmails(mailData);
    const verifiedCount = getVerifiedCount(mailData);
    const otherEmailsWithPasswords = otherEmails.filter(e => e.a_pass_mail);
    const estSonCompte = Number(user?.id_n) === mailData.id_n;

    const footer = (
        <>
            <button type="button" onClick={() => setShowAddEmailModal(true)} className="add-modal-submit-btn mail-modal-btn-success">
                <FaPlus aria-hidden="true" /> Ajouter un email
            </button>
            <button type="button" onClick={handleClose} className="add-modal-cancel-btn mail-modal-btn-close">
                Fermer
            </button>
        </>
    );

    return (
        <>
            <AppModal
                show={show}
                onClose={handleClose}
                contentClassName="mail-modal mail-modal--details add-modal-details-content large-modal"
                headerBg="linear-gradient(135deg, var(--color-text-main), var(--color-text-strong))"
                icon={<FaEnvelopeOpenText />}
                title="Détails Email"
                subtitle={`Matricule n° ${mailData.id_n ?? 'N/A'}`}
                footer={footer}
            >
                <div className="details-section mail-modal-section">
                    <SectionHeader section={SECTIONS.user} />
                    <div className="mail-modal-info-grid">
                        <InfoCard icon={FaUser} label="Utilisateur" value={mailData.materiel?.utilisateur} />
                        <InfoCard icon={FaUsers} label="Équipe" value={mailData.materiel?.equipe} />
                        <InfoCard icon={FaMapMarkerAlt} label="Local" value={mailData.materiel?.local?.nom_local} />
                        <InfoCard icon={FaMapMarkerAlt} label="Salle" value={mailData.materiel?.salle} />
                        <InfoCard icon={FaCalendarAlt} label="Date de création" value={formatDate(mailData.createdAt)} />
                    </div>
                </div>

                <div className="details-section mail-modal-section">
                    <SectionHeader section={SECTIONS.account} />
                    <div className="mail-modal-info-grid">
                        <InfoCard icon={FaHashtag} label="ID Utilisateur" value={mailData.id_user} />
                        <InfoCard
                            icon={FaShieldAlt}
                            label="Rôle"
                            value={roleLabels[mailData.role] || mailData.role}
                            badge={{
                                text: mailData.is_active ? 'Actif' : 'Désactivé',
                                className: mailData.is_active ? 'bg-success' : 'bg-danger'
                            }}
                        />
                        <InfoCard
                            icon={FaEnvelope}
                            label="Total Emails"
                            value={`${emails.length} email${emails.length > 1 ? 's' : ''}`}
                            badge={{
                                text: `${verifiedCount} vérifié${verifiedCount > 1 ? 's' : ''}`,
                                className: 'mail-modal-badge--info'
                            }}
                        />
                    </div>
                </div>

                {emails.length > 0 && (
                    <div className="details-section mail-modal-section">
                        <SectionHeader section={SECTIONS.emails} />
                        {primaryEmail && (
                            <div className="mail-modal-primary-email">
                                <div className="mail-modal-email-line">
                                    <FaEnvelope className="mail-modal-email-icon" aria-hidden="true" />
                                    <span className="mail-modal-email-address">
                                        {primaryEmail.email}
                                    </span>
                                    <span className="mail-modal-pill mail-modal-pill--primary">PRINCIPAL</span>
                                    <VerifiedPill verified={primaryEmail.is_verified} />
                                </div>
                            </div>
                        )}
                        {otherEmails.length > 0 && (
                            <div className="mail-modal-collapse">
                                <button
                                    type="button"
                                    className="mail-modal-collapse-toggle"
                                    onClick={() => setExpandedEmails(prev => !prev)}
                                    aria-expanded={expandedEmails}
                                >
                                    <span>Autres adresses ({otherEmails.length})</span>
                                    {expandedEmails
                                        ? <FaChevronUp className="mail-modal-collapse-chevron" aria-hidden="true" />
                                        : <FaChevronDown className="mail-modal-collapse-chevron" aria-hidden="true" />}
                                </button>
                                {expandedEmails && (
                                    <div className="mail-modal-collapse-body">
                                        {otherEmails.map((email, idx) => (
                                            <div key={email.id_uEmail || idx} className="mail-modal-collapse-row">
                                                <FaEnvelope className="mail-modal-collapse-row-icon" aria-hidden="true" />
                                                <span className="mail-modal-email-address mail-modal-email-address--secondary">
                                                    {email.email}
                                                </span>
                                                <VerifiedPill verified={email.is_verified} />
                                                <button
                                                    type="button"
                                                    className="btn-icon btn-icon--primary"
                                                    onClick={() => { setEditingEmail(email); setShowAddEmailModal(true); }}
                                                    title="Modifier cet email"
                                                    aria-label="Modifier cet email"
                                                >
                                                    <FaEdit size={14} aria-hidden="true" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {primaryEmail && (
                    <div className="details-section mail-modal-section">
                        <SectionHeader section={SECTIONS.security} />
                        <div className="mail-modal-stack">
                            {estSonCompte ? (
                                <p className="form-text mail-modal-hint">Votre mot de passe de connexion se change depuis votre profil.</p>
                            ) : (
                                <div>
                                    <button type="button" className="add-modal-submit-btn" onClick={reinitialiserMotDePasse} disabled={resetEnCours}>
                                        <FaKey aria-hidden="true" /> Réinitialiser le mot de passe
                                    </button>
                                    <p className="form-text mail-modal-hint">
                                        Le mot de passe de connexion n'est pas consultable : s'il est oublié, donnez-en un nouveau.
                                    </p>
                                </div>
                            )}
                            <MailPasswordField key={primaryEmail.id_uEmail} label="Mot de passe Principal Mail" email={primaryEmail} />
                            {otherEmailsWithPasswords.length > 0 && (
                                <div className="mail-modal-collapse">
                                    <button
                                        type="button"
                                        className="mail-modal-collapse-toggle"
                                        onClick={() => setExpandedPasswords(prev => !prev)}
                                        aria-expanded={expandedPasswords}
                                    >
                                        <span>Mots de passe secondaires ({otherEmailsWithPasswords.length})</span>
                                        {expandedPasswords
                                            ? <FaChevronUp className="mail-modal-collapse-chevron" aria-hidden="true" />
                                            : <FaChevronDown className="mail-modal-collapse-chevron" aria-hidden="true" />}
                                    </button>
                                    {expandedPasswords && (
                                        <div className="mail-modal-collapse-body mail-modal-stack">
                                            {otherEmailsWithPasswords.map((email, index) => (
                                                <MailPasswordField
                                                    key={email.id_uEmail}
                                                    label={`Mot de passe Secondaire Mail ${index + 1}`}
                                                    email={email}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </AppModal>

            <EditEmailModal
                show={showAddEmailModal}
                handleClose={() => { setShowAddEmailModal(false); setEditingEmail(null); }}
                userData={mailData}
                emailData={editingEmail}
                onSaved={handleEmailAdded}
            />
        </>
    );
}

export default DetailsMailModal;
