// Étiquettes QR des PC ou des écrans : aperçu et impression. Chaque code ouvre la
// fiche du poste (/m/<code PC>) ou de l'écran (/e/<code écran>), après connexion
// (pages/FichePoste). Un PC sans code, ou dont le code est en double, n'a pas
// d'étiquette : il est signalé pour être corrigé.
import React, { useMemo, useState } from 'react';
import { create } from 'qrcode';
import { FaQrcode, FaPrint, FaExclamationTriangle } from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import { cheminPoste, cheminEcran } from '../../utils/liensFiches';
import './Etiquettes.css';


// Adresse qui ne marche que depuis cet ordinateur : des étiquettes inutilisables
const estAdresseLocale = (hote) => ['localhost', '127.0.0.1', '[::1]'].includes(hote);

// Marge blanche autour du code, en modules, exigée par les lecteurs
const MARGE = 4;

/** Code QR en SVG (net à l'impression). */
export const CodeQr = ({ texte }) => {
  const { taille, chemin } = useMemo(() => {
    const { modules } = create(texte, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.get(y, x)) d += `M${x + MARGE} ${y + MARGE}h1v1h-1z`;
      }
    }
    return { taille: modules.size + 2 * MARGE, chemin: d };
  }, [texte]);
  return (
    <svg className="etq-qr" viewBox={`0 0 ${taille} ${taille}`} role="img" aria-label={`Code QR : ${texte}`} shapeRendering="crispEdges">
      <path d={chemin} />
    </svg>
  );
};

const cleCode = (m) => m.code_pc?.trim().toLowerCase() || '';

// Une fiche « Sans poste » n'a pas de PC à étiqueter. Les doublons se cherchent
// dans tout le parc, pas seulement dans les PC affichés.
const etiquettesPc = (materiels, parc) => {
  const postes = materiels.filter((m) => !m.est_vide);
  const nombre = {};
  parc.filter((m) => !m.est_vide).forEach((m) => { nombre[cleCode(m)] = (nombre[cleCode(m)] || 0) + 1; });
  const valide = (m) => cleCode(m) && !(nombre[cleCode(m)] > 1);
  return {
    etiquettes: postes.filter(valide)
      .map((m) => ({ id: m.id_materiels, code: m.code_pc.trim(), lien: window.location.origin + cheminPoste(m) })),
    sansCode: postes.filter((m) => !cleCode(m)),
    doublons: [...new Set(postes.filter((m) => cleCode(m) && !valide(m)).map((m) => m.code_pc.trim().toUpperCase()))],
  };
};
// Un écran réformé a quitté le parc
const etiquettesEcran = (ecrans) => ecrans.filter((e) => e.statut !== 'REFORME')
  .map((e) => ({ id: e.id_ecran, code: e.code_ecran, lien: window.location.origin + cheminEcran(e) }));

// Coupure après un tiret : « PCP-HP-0058-RFC » ne tient pas sur une ligne
const CodeSecable = ({ code }) => code.split('-').map((partie, i, parties) => (
  <React.Fragment key={i}>{partie}{i < parties.length - 1 && <>-<wbr /></>}</React.Fragment>
));

const LISTE_MAX = 10;
const enumerer = (noms) => noms.slice(0, LISTE_MAX).join(', ') + (noms.length > LISTE_MAX ? ` et ${noms.length - LISTE_MAX} autres` : '');

/**
 * Étiquettes des PC (`materiels` affichés, `parc` complet) ou, si `ecrans` est
 * fourni, des écrans. `sousTitre` remplace le rappel des filtres (étiquette d'un
 * seul équipement, ouverte depuis sa fiche).
 */
const EtiquettesModal = ({ onClose, materiels, parc = materiels, ecrans, sousTitre }) => {
  const [decoupe, setDecoupe] = useState(false);
  const { etiquettes, sansCode = [], doublons = [] } = ecrans
    ? { etiquettes: etiquettesEcran(ecrans) }
    : etiquettesPc(materiels, parc);
  const n = etiquettes.length;

  return (
    <AppModal
      show
      onClose={onClose}
      portal
      size="xl"
      icon={<FaQrcode />}
      title={ecrans ? 'Étiquettes QR des écrans' : 'Étiquettes QR des PC'}
      subtitle={sousTitre ?? (ecrans ? `${n} écran${n > 1 ? 's' : ''}, selon les filtres de la liste` : `${n} PC, selon les filtres de la page`)}
      overlayClassName="etq-overlay"
      footer={
        <>
          <button type="button" className="add-modal-cancel-btn" onClick={onClose}>Fermer</button>
          <button type="button" className="add-modal-submit-btn" onClick={() => window.print()} disabled={n === 0}>
            <FaPrint aria-hidden="true" /> Imprimer
          </button>
        </>
      }
    >
      <p className="etq-aide">
        Collez l&apos;étiquette sur {ecrans ? "l'écran" : 'le PC'}. Scannée avec un téléphone, elle ouvre la fiche
        {ecrans ? " de l'écran" : ' du poste'} : son utilisateur y signale un problème, la DSI y lit l&apos;historique.
      </p>
      {estAdresseLocale(window.location.hostname) && (
        <p className="etq-alerte" role="alert">
          <FaExclamationTriangle aria-hidden="true" /> Ces codes pointent vers {window.location.origin}, une adresse
          valable sur cet ordinateur seulement. Ouvrez l&apos;application par son adresse définitive avant d&apos;imprimer.
        </p>
      )}
      {sansCode.length > 0 && (
        <p className="etq-alerte" role="status">
          <FaExclamationTriangle aria-hidden="true" /> {sansCode.length} PC sans code, donc sans étiquette. Complétez le code PC
          de : {enumerer(sansCode.map((m) => `${m.utilisateur} (${m.caracteristiques || `fiche ${m.id_materiels}`})`))}.
        </p>
      )}
      {doublons.length > 0 && (
        <p className="etq-alerte" role="status">
          <FaExclamationTriangle aria-hidden="true" /> Code porté par plusieurs PC, donc sans étiquette : {enumerer(doublons)}.
          Corrigez le doublon.
        </p>
      )}
      <p className="etq-aide">
        Format 63,5 × 33,9 mm, 24 étiquettes par feuille A4 : planches prédécoupées 3 × 8. À l&apos;impression, choisissez
        l&apos;échelle 100 % et décochez « En-têtes et pieds de page ».
      </p>
      <label className="etq-option">
        <input type="checkbox" checked={decoupe} onChange={(e) => setDecoupe(e.target.checked)} />
        {' '}Imprimer les traits de découpe (papier non prédécoupé)
      </label>
      {n === 0 ? (
        <p className="etq-aide">{ecrans ? 'Aucun écran' : 'Aucun PC'} à étiqueter avec ces filtres.</p>
      ) : (
        <ul className={`etq-planche${decoupe ? ' etq-planche--decoupe' : ''}`}>
          {etiquettes.map(({ id, code, lien }) => (
            <li key={id} className="etq-etiquette">
              <CodeQr texte={lien} />
              <span className="etq-texte">
                <strong className="etq-code"><CodeSecable code={code} /></strong>
                <span>Un problème ? Scannez ce code.</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </AppModal>
  );
};

export default EtiquettesModal;
