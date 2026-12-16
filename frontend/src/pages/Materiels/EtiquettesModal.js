// Étiquettes QR des PC ou des écrans : aperçu et impression. Chaque code ouvre la
// fiche du poste (/m/:id) ou de l'écran (/e/:id), après connexion (pages/FichePoste).
// Le code PC n'étant ni obligatoire ni unique, le lien utilise l'identifiant.
import React, { useMemo } from 'react';
import { create } from 'qrcode';
import { FaQrcode, FaPrint, FaExclamationTriangle } from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import './Etiquettes.css';

export const lienFiche = (idMateriels, origine = window.location.origin) => `${origine}/m/${idMateriels}`;
export const lienFicheEcran = (idEcran, origine = window.location.origin) => `${origine}/e/${idEcran}`;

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

// Une fiche « Sans poste » n'a pas de PC à étiqueter
const etiquettesPc = (materiels) => materiels.filter((m) => !m.est_vide)
  .map((m) => ({ id: m.id_materiels, code: m.code_pc || `Fiche ${m.id_materiels}`, lien: lienFiche(m.id_materiels) }));
// Un écran réformé a quitté le parc
const etiquettesEcran = (ecrans) => ecrans.filter((e) => e.statut !== 'REFORME')
  .map((e) => ({ id: e.id_ecran, code: e.code_ecran, lien: lienFicheEcran(e.id_ecran) }));

/** Étiquettes des PC (`materiels`) ou, si `ecrans` est fourni, des écrans. */
const EtiquettesModal = ({ onClose, materiels, ecrans }) => {
  const etiquettes = ecrans ? etiquettesEcran(ecrans) : etiquettesPc(materiels);
  const n = etiquettes.length;

  return (
    <AppModal
      show
      onClose={onClose}
      portal
      size="xl"
      icon={<FaQrcode />}
      title={ecrans ? 'Étiquettes QR des écrans' : 'Étiquettes QR des PC'}
      subtitle={ecrans ? `${n} écran${n > 1 ? 's' : ''}, selon les filtres de la liste` : `${n} PC, selon les filtres de la page`}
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
      {n === 0 ? (
        <p className="etq-aide">{ecrans ? 'Aucun écran' : 'Aucun PC'} à étiqueter avec ces filtres.</p>
      ) : (
        <ul className="etq-planche">
          {etiquettes.map(({ id, code, lien }) => (
            <li key={id} className="etq-etiquette">
              <CodeQr texte={lien} />
              <span className="etq-texte">
                <strong className="etq-code">{code}</strong>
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
