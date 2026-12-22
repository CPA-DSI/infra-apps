import React, { useEffect, useState, useMemo, useCallback } from 'react';
import DataTable from 'react-data-table-component';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { Alert, Spinner } from 'react-bootstrap';
import Swal from 'sweetalert2';

import { FaFileExcel, FaPlus, FaSearch, FaTimes, FaSync, FaEnvelope, FaFileImport, FaUsers, FaHistory } from 'react-icons/fa';
import { fetchUsers, fetchAllMaterielsByIdN, updateUser, updateUserStatus, deleteUser } from '../../services/api';
import { ROLE_PERMISSIONS, ROLES, hasPermission, PERMISSIONS } from '../../config/api';
import { useAuth } from '../../contexts/AuthContext';
import DetailsMailModal from './DetailsMailModal';
import UserFormModal from './UserFormModal';
import JournalConsultationsModal from './JournalConsultationsModal';
import {
    getPrimaryEmail, getSecondaryEmail,
    formatUserStatus, formatUserRole, getEmailCount, getVerifiedEmailCount,
    getTicketCounts,
} from './mailInfoHelpers';
import { EditableRoleBadge } from './RoleBadges';
import StatCard from './StatCard';
import ActionButtons from './ActionButtons';
import ExpandableEmailRow from './ExpandableEmailRow';
import SearchableSelect from '../../components/SearchableSelect/SearchableSelect';
import PageHeader from '../../components/PageHeader/PageHeader';
import ExcelImportPanel from '../../components/ExcelImportPanel/ExcelImportPanel';
import { tableStyles, paginationOptions } from '../../styles/dataTableTheme';
import { STATS_CONFIG } from './mailInfoTableConfig';
import { toneClass } from '../../utils/tones';
import { useUserImportExport } from './useUserImportExport';
import { escapeHtml } from '../../utils/escapeHtml';
import { dateDuJour } from '../../utils/dateDuJour';

import './Mail.css';
import { swalButtons } from '../../utils/swal';

// Thème partagé ; seules les dimensions diffèrent (lignes plus hautes, cellules plus serrées).
const mailTableStyles = tableStyles({
    headCells: { style: { paddingLeft: '12px', paddingRight: '12px' } },
    cells: { style: { paddingLeft: '12px', paddingRight: '12px' } },
    rows: { style: { minHeight: '56px' } },
    noData: { style: { padding: 0, backgroundColor: 'transparent' } },
});

const filterClass = (value) => `form-select filter-pill ${value ? 'is-active' : ''}`;


const UsersManager = () => {
    const { user: moi } = useAuth();
    const peutSupprimer = hasPermission(moi?.role, PERMISSIONS.USERS_DELETE);

    const [users, setUsers] = useState([]);
    const [allMateriels, setAllMateriels] = useState([]);
    const [loading, setLoading] = useState(true);
    // ?recherche=… pré-remplit la recherche (liens « À traiter » de l'accueil)
    const [searchParams] = useSearchParams();
    const [filterText, setFilterText] = useState(() => searchParams.get('recherche') || '');
    const [filterEquipe, setFilterEquipe] = useState('');
    const [filterLocal, setFilterLocal] = useState('');
    const [filterRole, setFilterRole] = useState('');
    const [filterStatus, setFilterStatus] = useState('');
    const [showDetailsModal, setShowDetailsModal] = useState(false);
    const [showJournal, setShowJournal] = useState(false);
    const [currentMailData, setCurrentMailData] = useState(null);
    const [showUserModal, setShowUserModal] = useState(false);
    const [userModalMode, setUserModalMode] = useState('add');
    const [userModalData, setUserModalData] = useState(null);

    const [copyToast, setCopyToast] = useState({ show: false, message: '' });
    const [error, setError] = useState(null);
    const [successMessage, setSuccessMessage] = useState(null);

    const copyToClipboard = (text, label) => {
        navigator.clipboard.writeText(text).then(() => {
            setCopyToast({ show: true, message: `${label} copié !` });
            setTimeout(() => setCopyToast({ show: false, message: '' }), 2000);
        }).catch(err => {
            console.error('Erreur de copie:', err);
        });
    };

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const data = await fetchUsers();
            setUsers(data);
        } catch (error) {
            console.error('Erreur chargement utilisateurs:', error.message);
        } finally {
            setLoading(false);
        }
    }, []);

    const loadMaterielsList = async () => {
        try {
            const data = await fetchAllMaterielsByIdN();
            setAllMateriels(data);
        } catch (error) {
            console.error('Erreur chargement matériels:', error.message);
        }
    };

    useEffect(() => {
        loadData();
        loadMaterielsList();
    }, [loadData]);

    const handleRefresh = async () => {
        setLoading(true);
        await loadData();
        await loadMaterielsList();
    };

        const importExport = useUserImportExport({ onImported: handleRefresh });
    const { showImportSection, isImporting, toggleImportSection } = importExport;

    const handleResetFilters = () => {
        setFilterText('');
        setFilterEquipe('');
        setFilterLocal('');
        setFilterRole('');
        setFilterStatus('');
    };

    const filteredUsers = useMemo(() => {
        const searchText = filterText.toLowerCase();
        return users.filter(user => {
            const utilisateur = (user.materiel?.utilisateur || '').toLowerCase();
            const equipe = user.materiel?.equipe || '';
            const equipeLower = equipe.toLowerCase();
            const local = user.materiel?.local?.nom_local || '';
            const localLower = local.toLowerCase();
            const idN = (user.materiel?.id_n ?? user.id_n)?.toString().toLowerCase() || '';
            const email1 = getPrimaryEmail(user);
            const email2 = getSecondaryEmail(user);
            const role = user.role?.toLowerCase() || '';
            const searchMatch = utilisateur.includes(searchText) || equipeLower.includes(searchText) || localLower.includes(searchText) || idN.includes(searchText) || email1.includes(searchText) || email2.includes(searchText) || role.includes(searchText);
            const equipeMatch = !filterEquipe || equipe === filterEquipe;
            const localMatch = !filterLocal || local === filterLocal;
            const roleMatch = !filterRole || user.role === filterRole;
            const statusMatch = !filterStatus || formatUserStatus(user.is_active).label === filterStatus;
            
            return searchMatch && equipeMatch && localMatch && roleMatch && statusMatch;
        });
    }, [filterText, filterEquipe, filterLocal, filterRole, filterStatus, users]);

    const stats = useMemo(() => {
        const equipes = [...new Set(users.map(u => u.materiel?.equipe).filter(Boolean))];
        const userCount = users.filter(u => u.role === 'USER').length;
        const adminCount = users.filter(u => u.role === 'IT_ADMIN').length;
        const directionCount = users.filter(u => u.role === 'DIRECTION').length;
        const unknownRoleCount = users.filter(u => !u.role || !Object.keys(ROLE_PERMISSIONS).includes(u.role)).length;
        const actifsCount = users.filter(u => u.is_active !== false).length;
        const inactifsCount = users.filter(u => u.is_active === false).length;

        if (import.meta.env.DEV && actifsCount + inactifsCount !== users.length) {
            console.warn(`Incohérence stats: actifs (${actifsCount}) + inactifs (${inactifsCount}) !== total (${users.length})`);
        }
        const totalTickets = users.reduce((sum, u) => {
            const counts = getTicketCounts(u);
            return sum + counts.total;
        }, 0);
        
        return {
            total: users.length,
            actifs: actifsCount,
            inactifs: inactifsCount,
            avecEmail2: users.filter(u => getSecondaryEmail(u) && getSecondaryEmail(u).trim() !== '').length,
            equipes: equipes.length,
            admins: adminCount,
            users: userCount,
            direction: directionCount,
            unknownRoles: unknownRoleCount,
            tickets: totalTickets,
            filtres: filteredUsers.length,
            roleDetails: {
                USER: { count: userCount, percentage: users.length ? Math.round((userCount / users.length) * 100) : 0 },
                IT_ADMIN: { count: adminCount, percentage: users.length ? Math.round((adminCount / users.length) * 100) : 0 },
                DIRECTION: { count: directionCount, percentage: users.length ? Math.round((directionCount / users.length) * 100) : 0 }
            }
        };
    }, [users, filteredUsers]);

    const availableMateriels = useMemo(() => {
        const usedIds = new Set(users.map(u => u.materiel?.id_n || u.id_n).filter(Boolean));
        return allMateriels.filter(m => !usedIds.has(m.id_n));
    }, [users, allMateriels]);

    // Sans les mots de passe : ils se lisent un par un, sur la fiche de l'utilisateur
    const exportToExcel = () => {
        const dataToExport = users.map(u => ({
            'N°': u.id_n,
            'Utilisateur': u.materiel?.utilisateur || 'N/A',
            'Équipe': u.materiel?.equipe || 'N/A',
            'Site': u.materiel?.local?.nom_local || 'N/A',
            'Rôle': formatUserRole(u.role).label,
            'Statut': formatUserStatus(u.is_active).label,
            'Email Principal': getPrimaryEmail(u),
            'Email Secondaire': getSecondaryEmail(u),
            'Nb Emails': getEmailCount(u),
            'Emails Vérifiés': getVerifiedEmailCount(u),
            'Créé le': u.createdAt ? new Date(u.createdAt).toLocaleDateString('fr-FR') : '-',
            'Modifié le': u.updatedAt ? new Date(u.updatedAt).toLocaleDateString('fr-FR') : '-',
            "Date d'export": new Date().toLocaleDateString('fr-FR')
        }));

        const worksheet = XLSX.utils.json_to_sheet(dataToExport);

        if (worksheet['!ref']) {
            const range = XLSX.utils.decode_range(worksheet['!ref']);
            for (let C = range.s.c; C <= range.e.c; ++C) {
                const cellAddress = XLSX.utils.encode_cell({ c: C, r: 0 });
                if (worksheet[cellAddress]) {
                    worksheet[cellAddress].s = {
                        font: { bold: true },
                        fill: { fgColor: { rgb: 'F0F0F0' } }
                    };
                }
            }
            worksheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: range.e.c, r: 0 } }) };
        }

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Utilisateurs');

        const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([excelBuffer], { type: 'application/octet-stream' });

        const filename = `export_utilisateurs_${dateDuJour()}.xlsx`;
        saveAs(blob, filename);
    };

    const handleStatusUpdate = useCallback(async (user, isActive) => {
        try {
            await updateUserStatus(user.id_user, isActive);
            await loadData();

            Swal.fire({
                icon: 'success',
                title: 'Statut mis à jour !',
                text: isActive ? 'Le compte a été activé.' : 'Le compte a été désactivé.',
                timer: 2000, showConfirmButton: false, toast: true, position: 'top-end'
            });
            setSuccessMessage(isActive ? 'Le compte a été activé.' : 'Le compte a été désactivé.');
            setTimeout(() => setSuccessMessage(null), 3000);
        } catch (error) {
            console.error('Erreur lors du changement de statut:', error);
            Swal.fire({
                icon: 'error',
                title: 'Erreur',
                text: 'Impossible de modifier le statut. Veuillez réessayer.',
                confirmButtonText: 'OK'
            });
            setError('Impossible de modifier le statut. Veuillez réessayer.');
            setTimeout(() => setError(null), 5000);
        }
    }, [loadData]);

    const handleToggleStatus = useCallback((user, newStatus) => {
        const actionLabel = newStatus ? 'activer' : 'désactiver';

        Swal.fire({
            title: 'Êtes-vous sûr ?',
            html: `Cette action va <strong>${actionLabel}</strong> le compte de <strong>${escapeHtml(user.materiel?.utilisateur || 'cet utilisateur')}</strong>.`,
            icon: 'warning',
            showCancelButton: true,
            ...swalButtons(newStatus ? 'success' : 'danger'),
            confirmButtonText: `Oui, ${actionLabel}`,
            cancelButtonText: 'Annuler',
            reverseButtons: true
        }).then((result) => {
            if (result.isConfirmed) {
                handleStatusUpdate(user, newStatus);
            }
        });
    }, [handleStatusUpdate]);

    // Compte resté sans fiche matériel (N/A) : la fiche « Sans poste » a été
    // supprimée sans lui. Le serveur refuse (409) si une fiche existe encore.
    const handleDelete = useCallback(async (user) => {
        const adresses = (user.emails || []).map(e => `<li>${escapeHtml(e.email)}</li>`).join('');
        const result = await Swal.fire({
            title: 'Supprimer ce compte ?',
            html: `Le compte n° <strong>${escapeHtml(String(user.id_n))}</strong> et ses adresses seront supprimés définitivement :`
                + (adresses ? `<ul class="text-start mt-2 mb-0">${adresses}</ul>` : ''),
            icon: 'warning',
            showCancelButton: true,
            ...swalButtons('danger'),
            confirmButtonText: 'Oui, supprimer',
            cancelButtonText: 'Annuler',
            reverseButtons: true
        });
        if (!result.isConfirmed) return;
        try {
            const reponse = await deleteUser(user.id_user);
            await loadData();
            Swal.fire({
                icon: 'success',
                title: 'Compte supprimé',
                text: reponse?.message || 'Utilisateur supprimé avec succès',
                timer: 3000, showConfirmButton: false, toast: true, position: 'top-end'
            });
        } catch (err) {
            Swal.fire({ icon: 'error', title: 'Suppression impossible', text: err.message, confirmButtonText: 'OK' });
        }
    }, [loadData]);

    const openEdit = (user) => {
        setUserModalData(user);
        setUserModalMode('edit');
        setShowUserModal(true);
    };

    const openDetails = (user) => {
        setCurrentMailData(user);
        setShowDetailsModal(true);
    };

    const closeDetails = () => {
        setShowDetailsModal(false);
        setCurrentMailData(null);
    };

    const handleEmailAddedFromDetails = () => {
        loadData();
    };

    const calculateColumnWidth = (data, selector, options = {}) => {
        const { minWidth = 80, maxWidth = 400, extraPadding = 20, charWidth = 8 } = options;
        
        if (!data || data.length === 0) return minWidth;
        
        let maxLength = 0;
        data.forEach(row => {
            const value = selector(row);
            if (value) {
                const strValue = String(value);
                if (strValue.length > maxLength) {
                    maxLength = strValue.length;
                }
            }
        });
        
        const estimatedWidth = maxLength * charWidth + extraPadding;
        
        return Math.max(minWidth, Math.min(maxWidth, estimatedWidth));
    };

    const columnWidths = useMemo(() => {
        if (!users || users.length === 0) {
            return {
                id_n: { width: '65px' },
                utilisateur: { minWidth: '140px', maxWidth: '200px' },
                equipe: { minWidth: '150px', maxWidth: '220px' },
                site: { minWidth: '150px', maxWidth: '220px' },
                email_1: { minWidth: '180px', maxWidth: '350px' },
                email_2: { minWidth: '180px', maxWidth: '350px' },
                statut: { width: '110px' },
                emails: { width: '110px' },
                tickets: { width: '130px' },
                createdAt: { width: '110px' },
                updatedAt: { width: '110px' }
            };
        }

        return {
            id_n: {
                width: calculateColumnWidth(users, row => row.id_n, { minWidth: 50, maxWidth: 80, extraPadding: 15 }) + 'px'
            },
            utilisateur: {
                minWidth: calculateColumnWidth(users, row => row.materiel?.utilisateur || '', { minWidth: 100, maxWidth: 200, extraPadding: 30 }) + 'px',
                maxWidth: '250px'
            },
            equipe: {
                minWidth: calculateColumnWidth(users, row => row.materiel?.equipe || '', { minWidth: 100, maxWidth: 200, extraPadding: 30 }) + 'px',
                maxWidth: '280px'
            },
            site: {
                minWidth: calculateColumnWidth(users, row => row.materiel?.local?.nom_local || '', { minWidth: 100, maxWidth: 200, extraPadding: 30 }) + 'px',
                maxWidth: '280px'
            },
            email_1: {
                minWidth: calculateColumnWidth(users, row => getPrimaryEmail(row), { minWidth: 150, maxWidth: 300, extraPadding: 40 }) + 'px',
                maxWidth: '400px'
            },
            email_2: {
                minWidth: calculateColumnWidth(users, row => getSecondaryEmail(row), { minWidth: 150, maxWidth: 300, extraPadding: 40 }) + 'px',
                maxWidth: '400px'
            },
            statut: { width: '110px' },
            nbEmails: { width: '110px' },
            emails: { width: '110px' },
            tickets: { width: '130px' },
            createdAt: { width: '110px' },
            updatedAt: { width: '110px' }
        };
    }, [users]);

    // Fonction pour mettre à jour le rôle directement depuis le tableau
    const handleRoleUpdate = useCallback(async (user, newRole) => {
        try {
            await updateUser(user.id_user, { role: newRole });
            await loadData();

            Swal.fire({
                icon: 'success',
                title: 'Rôle mis à jour !',
                text: `Le rôle a été changé en ${formatUserRole(newRole).label}`,
                timer: 2000, showConfirmButton: false, toast: true, position: 'top-end'
            });
            setSuccessMessage(`Le rôle a été changé en ${formatUserRole(newRole).label}`);
            setTimeout(() => setSuccessMessage(null), 3000);
        } catch (error) {
            console.error('Erreur lors du changement de rôle:', error);
            Swal.fire({
                icon: 'error',
                title: 'Erreur',
                text: 'Impossible de modifier le rôle. Veuillez réessayer.',
                confirmButtonText: 'OK'
            });
            setError('Impossible de modifier le rôle. Veuillez réessayer.');
            setTimeout(() => setError(null), 5000);
        }
    }, [loadData]);

    // Confirmation avant tout changement de rôle depuis le tableau : un simple
    // choix dans la liste ne doit pas suffire à donner (ou retirer) des droits.
    const handleRoleChangeRequest = useCallback((user, newRole) => {
        const fromLabel = formatUserRole(user.role).label;
        const toLabel = formatUserRole(newRole).label;
        const grantsPrivileges = newRole !== 'USER';

        Swal.fire({
            title: 'Changer le rôle ?',
            html: `Le rôle de <strong>${escapeHtml(user.materiel?.utilisateur || 'cet utilisateur')}</strong> va passer de <strong>${escapeHtml(fromLabel)}</strong> à <strong>${escapeHtml(toLabel)}</strong>.`
                + (grantsPrivileges ? '<br><br>Ce rôle donne des droits d\'administration étendus.' : ''),
            icon: 'warning',
            showCancelButton: true,
            ...swalButtons(grantsPrivileges ? 'danger' : 'primary'),
            confirmButtonText: 'Oui, changer',
            cancelButtonText: 'Annuler',
            reverseButtons: true
        }).then((result) => {
            if (result.isConfirmed) {
                handleRoleUpdate(user, newRole);
            }
        });
    }, [handleRoleUpdate]);

    const columns = useMemo(() => [
        { 
            name: 'N°', 
            selector: row => row.id_n, 
            sortable: true, grow: 1, width: '100px', center: true
        },
        {
            name: 'Utilisateur', 
            selector: row => row.materiel?.utilisateur || 'Aucun', 
            sortable: true, 
            minWidth: columnWidths.utilisateur.minWidth,
            maxWidth: columnWidths.utilisateur.maxWidth,
            grow: 1,
            wrap: true,
            cell: row => (
                <span className="fw-medium mail-user-name">
                    {row.materiel?.utilisateur || 'N/A'}
                </span>
            ),
        },
        { 
            name: 'Équipe', 
            selector: row => row.materiel?.equipe || 'N/A', 
            sortable: true, 
            minWidth: columnWidths.equipe.minWidth,
            maxWidth: columnWidths.equipe.maxWidth,
            grow: 1,
            wrap: true,
            cell: row => {
                const equipe = row.materiel?.equipe || 'N/A';
                if (equipe === 'N/A') {
                    return <span className="text-muted small">N/A</span>;
                }
                return (
                    <span className="badge rounded-pill fw-medium mail-tag mail-tag--team">
                        {equipe}
                    </span>
                );
            }
        },
        {
            name: 'Site',
            selector: row => row.materiel?.local?.nom_local || 'N/A',
            sortable: true,
            minWidth: columnWidths.site.minWidth,
            maxWidth: columnWidths.site.maxWidth,
            grow: 1,
            wrap: true,
            cell: row => {
                const site = row.materiel?.local?.nom_local || 'N/A';
                if (site === 'N/A') {
                    return <span className="text-muted small">N/A</span>;
                }
                return (
                    <span className="badge rounded-pill fw-medium mail-tag mail-tag--site">
                        {site}
                    </span>
                );
            }
        },
        {
            name: 'Rôle', 
            selector: row => row.role, 
            sortable: true, 
            width: '160px',
            center: true,
            cell: row => (
                <EditableRoleBadge 
                    row={row} 
                    onRoleChange={handleRoleChangeRequest}
                />
            )
        },
        {
            name: 'Statut',
            selector: row => formatUserStatus(row.is_active).label,
            sortable: true,
            width: '120px',
            center: true,
            cell: row => {
                const { label, tone, Icon } = formatUserStatus(row.is_active);
                return (
                    <span className={`badge rounded-pill mail-status-pill ${toneClass(tone)}`}>
                        <Icon className="mail-status-pill-icon" aria-hidden="true" />
                        <span>{label}</span>
                    </span>
                );
            }
        },
        
        {
            name: 'Email Principal',
            selector: row => getPrimaryEmail(row),
            sortable: true,
            minWidth: columnWidths.email_1.minWidth,
            maxWidth: columnWidths.email_1.maxWidth,
            grow: 3,
            wrap: true,
            expandableRows: true,
            expandableRowComponent: ({ data }) => <ExpandableEmailRow data={data} />,
            expandableRowSelector: row => (row.emails?.length || 0) > 1,
            expandableRowExpanded: (row) => false,
            cell: row => {
                const primary = row.emails?.find(e => e.is_primary) || row.emails?.[0];
                const isVerified = primary?.is_verified;
                const emailCount = row.emails?.length || 0;

                return (
                    <div
                        className="email-cell email-primary cursor-pointer"
                        onClick={() => copyToClipboard(getPrimaryEmail(row), 'Email principal')}
                        title={emailCount > 1 ? 'Cliquez pour copier l\'email principal. Développez pour voir tous les emails.' : 'Cliquez pour copier'}
                    >
                        <span className="mail-email-text">{getPrimaryEmail(row)}</span>
                        {isVerified ? (
                            <span className="email-badge-verified">✓ Vérifié</span>
                        ) : (
                            primary && <span className="email-badge-unverified">Non vérifié</span>
                        )}
                        {emailCount > 1 && (
                            <FaUsers
                                size={10}
                                className="mail-email-multi"
                                title={`${emailCount} email(s) au total. Développez pour voir tous les emails.`}
                            />
                        )}
                    </div>
                );
            }
        },
        {
            name: 'Nb Emails',
            center: true,
            width: '110px',
            sortable: true,
            cell: row => {
                const count = row.emails?.length || 0;
                const verified = row.emails?.filter(e => e.is_verified).length || 0;
                const hasMultiple = count > 1;

                return (
                    <div className="text-center">
                        <div className={`mail-email-count ${hasMultiple ? 'has-multiple' : ''}`}>
                            <FaEnvelope size={9} aria-hidden="true" />
                            {count}
                        </div>
                        {count > 0 && (
                            <div className={`mail-verified-count ${verified > 0 ? 'is-verified' : ''}`}>
                                ✓{verified}
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            name: 'Modifié le',
            selector: row => row.updatedAt,
            sortable: true,
            width: columnWidths.updatedAt.width,
            center: true,
            cell: row => (
                <span className="text-muted small">
                    {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString('fr-FR') : '-'}
                </span>
            )
        },
        {
            name: 'Actions',
            cell: row => (
                <ActionButtons row={row} handleView={openDetails} handleEdit={openEdit} handleToggleStatus={handleToggleStatus}
                    handleDelete={peutSupprimer && Number(row.id_n) !== Number(moi?.id_n) ? handleDelete : undefined} />
            ),
            ignoreRowClick: true, 
            button: true, 
            width: '150px', 
            center: true
        }
    ], [columnWidths, handleRoleChangeRequest, handleToggleStatus, handleDelete, peutSupprimer, moi?.id_n]);

    return (
        <div className="container-fluid py-2 px-2 page-mail">

            <PageHeader
                icon={<FaEnvelope />}
                title="Gestion des Utilisateurs"
                subtitle="Administrez les accès et rôles de vos collaborateurs"
                background="var(--gradient-brand)"
                actions={
                    <>
                        <button type="button" className="btn-refresh" onClick={handleRefresh} disabled={loading} title="Actualiser" aria-label="Actualiser">
                            <FaSync className={loading ? 'fa-spin' : ''} />
                        </button>

                        <button type="button" className={`btn-pill btn-pill-success shadow-sm ${showImportSection ? 'active' : ''}`} onClick={toggleImportSection} disabled={isImporting} title="Importer des données">
                            {isImporting ? <Spinner animation="border" size="sm" /> : <FaFileImport size={13} />}
                            <span>{isImporting ? 'Import...' : 'Importer'}</span>
                        </button>

                        <button type="button" className="btn-pill btn-pill-warning shadow-sm" onClick={exportToExcel} title="Exporter les données">
                            <FaFileExcel size={13} />
                            <span>Exporter</span>
                        </button>

                        <button type="button" className="btn-pill btn-pill-warning shadow-sm" onClick={() => setShowJournal(true)} title="Voir qui a consulté un mot de passe">
                            <FaHistory size={13} />
                            <span>Journal</span>
                        </button>

                        <button type="button" className="btn-pill btn-pill-primary shadow-sm" onClick={() => { setUserModalData(null); setUserModalMode('add'); setShowUserModal(true); }} title="Ajouter un nouvel utilisateur">
                            <FaPlus size={14} />
                            <span>Ajouter</span>
                        </button>
                    </>
                }
            />

            {showImportSection && (
                <ExcelImportPanel
                    {...importExport}
                    title="Importer des utilisateurs"
                    variant="brand"
                    successLabel="utilisateur(s) importé(s)"
                    successFallback="Les utilisateurs ont été importés avec succès."
                    showCloseOnFailure
                />
            )}

            {copyToast.show && (
                <div className="position-fixed bottom-0 end-0 m-4 p-3 bg-success text-white rounded shadow mail-copy-toast" role="status">
                    ✓ {copyToast.message}
                </div>
            )}

            <div className="border-0 shadow-lg mail-main-card">
                <div className="p-4 p-lg-5">

                    {error && <Alert variant="danger" className="mb-3">{error}</Alert>}
                    {successMessage && <Alert variant="success" className="mb-3">{successMessage}</Alert>}

                    <div className="row mb-4 g-3">
                        {STATS_CONFIG.map((config, index) => (
                            <div
                                className="col-6 col-lg-3 mail-stat-col"
                                key={config.key}
                                style={{ animationDelay: `${index * 0.1}s` }}
                            >
                                <StatCard icon={config.icon} value={stats[config.key]} label={config.label} tone={config.tone} tooltip={config.tooltip} />
                            </div>
                        ))}
                    </div>

                    <div className="row mb-4 g-3">
                        <div className="col-md-3 col-lg-3">
                            <div className="bg-light rounded-pill px-3 py-2 border-0 shadow-sm mail-search">
                                <span className="mail-search-icon" aria-hidden="true"><FaSearch /></span>
                                <input
                                    type="text" placeholder="Rechercher un collaborateur..." aria-label="Rechercher un collaborateur" value={filterText} onChange={e => setFilterText(e.target.value)}
                                    className="mail-search-input"
                                />
                                {filterText && (
                                    <button type="button" className="mail-search-clear" onClick={() => setFilterText('')} aria-label="Effacer la recherche">
                                        <FaTimes />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="col-md-3 col-lg-3">
                            <SearchableSelect
                                value={filterEquipe}
                                onChange={setFilterEquipe}
                                options={[...new Set(users.map(u => u.materiel?.equipe).filter(Boolean))]}
                                allLabel="Toutes les équipes"
                                variant="filter"
                                styleClass={filterClass(filterEquipe)}
                            />
                        </div>

                        <div className="col-md-2 col-lg-2">
                            <select
                                value={filterLocal}
                                onChange={(e) => setFilterLocal(e.target.value)}
                                className={filterClass(filterLocal)}
                                aria-label="Filtrer par site"
                            >
                                <option value="">Tous les sites</option>
                                {[...new Set(users.map(u => u.materiel?.local?.nom_local).filter(Boolean))].map(local => (
                                    <option key={local} value={local}>{local}</option>
                                ))}
                            </select>
                        </div>

                        <div className="col-md-2 col-lg-2">
                            <select
                                value={filterRole} onChange={(e) => setFilterRole(e.target.value)} className={filterClass(filterRole)} aria-label="Filtrer par rôle"
                            >
                                <option value="">Tous les rôles</option>
                                {Object.entries(ROLES).map(([value, { label }]) => (
                                    <option key={value} value={value}>{label}</option>
                                ))}
                            </select>
                        </div>

                        <div className="col-md-2 col-lg-2">
                            <select
                                value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={filterClass(filterStatus)} aria-label="Filtrer par statut"
                            >
                                <option value="">Tous les statuts</option>
                                <option value="Actif">Actif</option>
                                <option value="Désactivé">Désactivé</option>
                            </select>
                        </div>

                        <div className="col-md-auto">
                            <div className="d-flex gap-2 align-items-center">
                                {(filterText || filterEquipe || filterLocal || filterRole || filterStatus) && (
                                    <button type="button" className="mail-reset-btn" onClick={handleResetFilters}>
                                        <FaTimes size={12} aria-hidden="true" />
                                        Réinitialiser
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="table-responsive">
                        <DataTable
                            keyField="id_user"
                            columns={columns}
                            data={filteredUsers}
                            pagination
                            paginationComponentOptions={paginationOptions}
                            highlightOnHover
                            pointerOnHover
                            responsive
                            customStyles={mailTableStyles}
                            progressPending={loading}
                            progressComponent={
                                <div className="p-5 text-center">
                                    <div className="spinner-grow text-primary mail-loading-spinner" role="status"></div>
                                    <p className="text-muted mt-3">Chargement des données...</p>
                                </div>
                            }
                            noDataComponent={
                                <div className="mail-empty">
                                    <div className="mail-empty-icon" aria-hidden="true">📭</div>
                                    <p className="mail-empty-title">Aucun utilisateur ne correspond aux critères</p>
                                    <p className="mail-empty-hint">Réessayez avec d'autres filtres</p>
                                </div>
                            }
                        />
                    </div>
                </div>
            </div>

            {showUserModal && (
                <UserFormModal
                    show={showUserModal}
                    mode={userModalMode}
                    userData={userModalData}
                    availableMateriels={availableMateriels}
                    onSaved={handleRefresh}
                    handleClose={() => setShowUserModal(false)}
                />
            )}

            {showJournal && <JournalConsultationsModal onClose={() => setShowJournal(false)} />}

            <DetailsMailModal show={showDetailsModal} handleClose={closeDetails} mailData={currentMailData} onEmailAdded={handleEmailAddedFromDetails} />

        </div>
    );
};

export default UsersManager;