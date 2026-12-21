// Fiche d'un poste, ouverte en scannant son étiquette QR (/m/:id). Pensée pour un
// téléphone : signaler un problème d'abord, puis le poste et son historique. La DSI
// y voit aussi le détail complet du poste (FichePosteDetail).
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaExclamationCircle, FaDesktop } from 'react-icons/fa';
import { fetchFichePoste } from '../../services/api';
import { toneClass } from '../../utils/tones';
import { STATUS_CONFIG } from '../Tickets/ticketConfig';
import { TYPE_CONFIG, libelleSousType } from '../Interventions/interventionConfig';
import { useAuth } from '../../contexts/AuthContext';
import { canViewAllMateriels, hasPermission, PERMISSIONS } from '../../config/api';
import FichePosteDetail from './FichePosteDetail';
import { formatDate } from './ficheFormat';
import './FichePoste.css';

const FichePoste = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const estDsi = canViewAllMateriels(user?.role);
  const voitMotsDePasse = hasPermission(user?.role, PERMISSIONS.MATERIELS_WRITE);
  const [etat, setEtat] = useState({ id: null, fiche: null, erreur: null });

  useEffect(() => {
    let actif = true;
    fetchFichePoste(id)
      .then((fiche) => actif && setEtat({ id, fiche, erreur: null }))
      .catch((err) => actif && setEtat({ id, fiche: null, erreur: err.message || 'Fiche indisponible.' }));
    return () => { actif = false; };
  }, [id]);

  if (etat.id !== id) return <p className="fiche-message" role="status">Chargement de la fiche…</p>;

  if (etat.erreur) {
    return (
      <div className="fiche-poste">
        <h1 className="fiche-titre">Fiche du poste</h1>
        <p className="fiche-erreur" role="alert">{etat.erreur}</p>
        <Link className="btn btn-outline-secondary" to="/Home">Retour à l&apos;accueil</Link>
      </div>
    );
  }

  const { fiche } = etat;
  const infos = [
    ['Utilisateur', fiche.est_vide ? `${fiche.utilisateur} (sans PC)` : fiche.utilisateur],
    ['Matricule', estDsi && fiche.id_n],
    ['Équipe', fiche.equipe],
    ['Emplacement', [fiche.nom_local, fiche.salle && `salle ${fiche.salle}`].filter(Boolean).join(', ')],
    ['Configuration', fiche.caracteristiques],
    ['Système', fiche.systeme],
    ['État', fiche.etat_pc],
    ['Batterie', fiche.etat_batterie],
    ['Écran', [fiche.ecran, fiche.code_ecran].filter(Boolean).join(' ')],
    ['Date du PC', formatDate(fiche.date_pc)],
    ['Date de l\'écran', estDsi && formatDate(fiche.date_ecran)],
    ['Commentaire', estDsi && fiche.commentaire],
  ].filter(([, valeur]) => valeur);

  return (
    <div className="fiche-poste">
      <header className="fiche-entete">
        <span className="fiche-icone" aria-hidden="true"><FaDesktop /></span>
        <div>
          <h1 className="fiche-titre">{fiche.code_pc || `Fiche ${fiche.id_materiels}`}</h1>
          {fiche.nom_marque && <p className="fiche-sous-titre">{fiche.nom_marque}</p>}
        </div>
      </header>

      <Link className="btn btn-primary btn-lg fiche-action" to={`/Tickets?nouveau=1&materiel=${fiche.id_materiels}`}>
        <FaExclamationCircle aria-hidden="true" /> Signaler un problème
      </Link>

      <section className="fiche-carte" aria-labelledby="fiche-infos">
        <h2 id="fiche-infos" className="fiche-section">Le poste</h2>
        <dl className="fiche-infos">
          {infos.map(([libelle, valeur]) => (
            <div key={libelle}>
              <dt>{libelle}</dt>
              <dd>{valeur}</dd>
            </div>
          ))}
        </dl>
      </section>

      {estDsi && <FichePosteDetail fiche={fiche} voitMotsDePasse={voitMotsDePasse} />}

      <section className="fiche-carte" aria-labelledby="fiche-tickets">
        <h2 id="fiche-tickets" className="fiche-section">{estDsi ? 'Derniers tickets' : 'Mes demandes sur ce poste'}</h2>
        {fiche.tickets.length === 0 ? <p className="fiche-vide">Aucun ticket.</p> : (
          <ul className="fiche-liste">
            {fiche.tickets.map((t) => {
              const statut = STATUS_CONFIG[t.statut] || STATUS_CONFIG.NOUVEAU;
              return (
                <li key={t.idTicket}>
                  <Link to={`/Tickets?ticket=${t.idTicket}`}>{t.titre}</Link>
                  <span className={`fiche-badge tone-chip ${toneClass(statut.tone)}`}>{statut.label}</span>
                  <span className="fiche-detail">{formatDate(t.dateCreation)} · {t.numeroTicket}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {estDsi && (
        <section className="fiche-carte" aria-labelledby="fiche-interventions">
          <h2 id="fiche-interventions" className="fiche-section">Dernières interventions</h2>
          {fiche.interventions.length === 0 ? <p className="fiche-vide">Aucune intervention.</p> : (
            <ul className="fiche-liste">
              {fiche.interventions.map((i) => (
                <li key={i.id_intervention}>
                  <strong>{[TYPE_CONFIG[i.type]?.label, i.sous_type && libelleSousType(i.type, i.sous_type)].filter(Boolean).join(' – ')}</strong>
                  <span className="fiche-detail">{[formatDate(i.date_intervention), i.nom_technicien].filter(Boolean).join(' · ')}</span>
                  <span className="fiche-texte">{i.solution || i.description}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default FichePoste;
