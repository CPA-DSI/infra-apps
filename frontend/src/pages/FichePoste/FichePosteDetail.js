// Détail d'un poste réservé à la DSI, sous la fiche ouverte depuis l'étiquette QR :
// le contenu de la fenêtre Détails de la page Matériels, mis en page pour un
// téléphone (réseau et connectiques, accès, licences, documents, affectations).
import React from 'react';
import { Link } from 'react-router-dom';
import { FaCheckCircle, FaTimesCircle } from 'react-icons/fa';
import { fetchMaterielPassword, getDocumentFileUrl } from '../../services/api';
import { CATEGORY_CONFIG } from '../Documents/documentCategories';
import MotDePasseMasque from '../../components/MotDePasse/MotDePasseMasque';
import { cheminEcran } from '../../utils/liensFiches';
import { formatDate, periode } from './ficheFormat';

const OuiNon = ({ valeur }) => {
  if (valeur === null || valeur === undefined) return <span className="fiche-vide">Non renseigné</span>;
  return valeur
    ? <span className="fiche-oui"><FaCheckCircle aria-hidden="true" /> Oui</span>
    : <span className="fiche-non"><FaTimesCircle aria-hidden="true" /> Non</span>;
};

const Carte = ({ id, titre, children }) => (
  <section className="fiche-carte" aria-labelledby={id}>
    <h2 id={id} className="fiche-section">{titre}</h2>
    {children}
  </section>
);

const estEchu = (date) => date && new Date(date) < new Date(new Date().toDateString());

const ListeDocuments = ({ documents, vide }) => (documents.length === 0 ? <p className="fiche-vide">{vide}</p> : (
  <ul className="fiche-liste">
    {documents.map((d) => (
      <li key={d.id}>
        <a href={getDocumentFileUrl(d.id, { inline: true })} target="_blank" rel="noopener noreferrer">{d.nom_fichier}</a>
        {estEchu(d.date_echeance) && <span className="fiche-badge tone-chip tone--danger">Échue</span>}
        <span className="fiche-detail">
          {[CATEGORY_CONFIG[d.categorie]?.label, d.date_echeance && `Échéance : ${formatDate(d.date_echeance)}`].filter(Boolean).join(' · ')}
        </span>
      </li>
    ))}
  </ul>
));

const FichePosteDetail = ({ fiche, voitMotsDePasse }) => {
  const documents = fiche.documents || [];
  const schemas = documents.filter((d) => d.categorie === 'SCHEMA_RESEAU');
  const licences = documents.filter((d) => d.categorie === 'LICENCE_LOGICIELLE');
  const autres = documents.filter((d) => !['SCHEMA_RESEAU', 'LICENCE_LOGICIELLE'].includes(d.categorie));
  const affectations = fiche.affectations || [];

  return (
    <>
      <Carte id="fiche-reseau" titre="Réseau et connectiques">
        <dl className="fiche-infos">
          {[['LAN (réseau filaire)', fiche.lan], ['HDMI', fiche.hdmi], ['USB', fiche.usb], ['Clavier externe', fiche.clavier]].map(([libelle, valeur]) => (
            <div key={libelle}>
              <dt>{libelle}</dt>
              <dd><OuiNon valeur={valeur} /></dd>
            </div>
          ))}
        </dl>
        {schemas.length > 0 && (
          <>
            <h3 className="fiche-sous-section">Schémas réseau</h3>
            <ListeDocuments documents={schemas} />
          </>
        )}
      </Carte>

      {voitMotsDePasse && !fiche.est_vide && (
        <Carte id="fiche-acces" titre="Accès">
          <dl className="fiche-infos">
            {[['Mot de passe local', 'mdp_pc'], ['Mot de passe admin', 'mdp_admin']].map(([libelle, champ]) => (
              <div key={champ}>
                <dt>{libelle}</dt>
                <dd className="fiche-mdp">
                  <MotDePasseMasque
                    label={libelle}
                    existe={fiche[`a_${champ}`]}
                    charger={() => fetchMaterielPassword(fiche.id_materiels, champ)}
                    valueClassName="fiche-mdp-valeur"
                    toggleClassName="btn btn-sm btn-outline-secondary"
                  />
                </dd>
              </div>
            ))}
          </dl>
        </Carte>
      )}

      <Carte id="fiche-licences" titre="Licences">
        <ListeDocuments documents={licences} vide="Aucune licence liée à ce poste." />
      </Carte>

      {autres.length > 0 && (
        <Carte id="fiche-documents" titre="Autres documents">
          <ListeDocuments documents={autres} />
        </Carte>
      )}

      <Carte id="fiche-affectations" titre="Dernières affectations">
        {affectations.length === 0 ? <p className="fiche-vide">Aucune affectation enregistrée.</p> : (
          <ul className="fiche-liste">
            {affectations.map((a) => (
              <li key={a.id_affectation}>
                <strong>
                  {a.type_affectation === 'ECRAN'
                    ? <>Écran {a.ecran ? <Link to={cheminEcran(a.ecran)}>{a.ecran.code_ecran}</Link> : ''}</>
                    : 'PC'}
                  {' – '}{a.nom_utilisateur || 'Stock'}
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
      </Carte>
    </>
  );
};

export default FichePosteDetail;
