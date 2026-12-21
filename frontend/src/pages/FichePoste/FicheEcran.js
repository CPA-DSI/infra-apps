// Fiche d'un écran, ouverte en scannant son étiquette QR (/e/:id). Même mise en page
// que la fiche d'un poste. L'écran pouvant changer de poste, le signalement porte
// sur le poste où il est installé au moment du scan.
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaExclamationCircle, FaTv } from 'react-icons/fa';
import { fetchFicheEcran, STATUTS_ECRAN_LABELS } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { canViewAllMateriels } from '../../config/api';
import { cheminPoste } from '../../utils/liensFiches';
import { formatDate, periode } from './ficheFormat';
import './FichePoste.css';

const FicheEcran = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const estDsi = canViewAllMateriels(user?.role);
  const [etat, setEtat] = useState({ id: null, fiche: null, erreur: null });

  useEffect(() => {
    let actif = true;
    fetchFicheEcran(id)
      .then((fiche) => actif && setEtat({ id, fiche, erreur: null }))
      .catch((err) => actif && setEtat({ id, fiche: null, erreur: err.message || 'Fiche indisponible.' }));
    return () => { actif = false; };
  }, [id]);

  if (etat.id !== id) return <p className="fiche-message" role="status">Chargement de la fiche…</p>;

  if (etat.erreur) {
    return (
      <div className="fiche-poste">
        <h1 className="fiche-titre">Fiche de l&apos;écran</h1>
        <p className="fiche-erreur" role="alert">{etat.erreur}</p>
        <Link className="btn btn-outline-secondary" to="/Home">Retour à l&apos;accueil</Link>
      </div>
    );
  }

  const { fiche } = etat;
  const { materiel: poste } = fiche;
  const codePoste = poste && (poste.code_pc || `Fiche ${poste.id_materiels}`);
  const infos = [
    ['Statut', STATUTS_ECRAN_LABELS[fiche.statut] || fiche.statut],
    ['Utilisateur', poste?.utilisateur],
    ['Équipe', poste?.equipe],
    ['Emplacement', [poste?.local?.nom_local, poste?.salle && `salle ${poste.salle}`].filter(Boolean).join(', ')],
    ['Poste', poste && <Link to={cheminPoste(poste)}>{codePoste}</Link>],
    ['Date de l\'écran', formatDate(fiche.date_ecran)],
    ['Commentaire', fiche.commentaire],
  ].filter(([, valeur]) => valeur);

  return (
    <div className="fiche-poste">
      <header className="fiche-entete">
        <span className="fiche-icone" aria-hidden="true"><FaTv /></span>
        <div>
          <h1 className="fiche-titre">{fiche.code_ecran}</h1>
          {fiche.modele && <p className="fiche-sous-titre">{fiche.modele}</p>}
        </div>
      </header>

      {poste && (
        <Link
          className="btn btn-primary btn-lg fiche-action"
          to={`/Tickets?nouveau=1&materiel=${poste.id_materiels}&ecran=${encodeURIComponent(fiche.code_ecran)}`}
        >
          <FaExclamationCircle aria-hidden="true" /> Signaler un problème
        </Link>
      )}

      <section className="fiche-carte" aria-labelledby="fiche-infos">
        <h2 id="fiche-infos" className="fiche-section">L&apos;écran</h2>
        <dl className="fiche-infos">
          {infos.map(([libelle, valeur]) => (
            <div key={libelle}>
              <dt>{libelle}</dt>
              <dd>{valeur}</dd>
            </div>
          ))}
        </dl>
      </section>

      {estDsi && (
        <section className="fiche-carte" aria-labelledby="fiche-affectations">
          <h2 id="fiche-affectations" className="fiche-section">Historique des affectations</h2>
          {fiche.affectations.length === 0 ? <p className="fiche-vide">Aucun déplacement enregistré.</p> : (
            <ul className="fiche-liste">
              {fiche.affectations.map((a) => (
                <li key={a.id_affectation}>
                  <strong>
                    {a.nom_utilisateur || 'Stock'}
                    {/* Lien vers le PC, sauf s'il a été supprimé du parc */}
                    {a.materiel && (a.materiel.date_suppression
                      ? ` – ${a.materiel.code_pc || 'PC supprimé'}`
                      : <> – <Link to={cheminPoste(a.materiel)}>{a.materiel.code_pc || `Fiche ${a.materiel.id_materiels}`}</Link></>)}
                  </strong>
                  {!a.date_fin && <span className="fiche-badge tone-chip tone--success">En cours</span>}
                  <span className="fiche-detail">{[periode(a), a.nom_affecte_par && `par ${a.nom_affecte_par}`].filter(Boolean).join(' · ')}</span>
                  {(a.motif || a.etat_remise) && (
                    <span className="fiche-texte">{[a.motif, a.etat_remise && `État à la remise : ${a.etat_remise}`].filter(Boolean).join(' · ')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default FicheEcran;
