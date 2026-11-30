// Aperçu d'un import d'interventions : nombre de lignes à importer, doublons et
// erreurs (détail par ligne), puis confirmation. Seules les lignes valides et
// non dupliquées sont créées.
import React from 'react';
import { FaFileImport } from 'react-icons/fa';
import AppModal from '../../components/AppModal/AppModal';
import { toneClass } from '../../utils/tones';

const STATUTS = {
  erreur: { label: 'Erreur', tone: 'danger' },
  doublon: { label: 'Doublon', tone: 'secondary' },
  ok: { label: 'Avertissement', tone: 'warning' },
};

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

const ImportInterventionsModal = ({ apercu, nomFichier, onClose, onConfirm, importing }) => {
  if (!apercu) return null;
  const { total, a_importer: aImporter, doublons, erreurs, lignes } = apercu;

  return (
    <AppModal
      show
      onClose={importing ? () => {} : onClose}
      title="Importer des interventions"
      subtitle={nomFichier}
      icon={<FaFileImport />}
      size="lg"
      bodyClassName="itv-modal-body"
      footer={
        <>
          <button type="button" className="add-modal-cancel-btn" onClick={onClose} disabled={importing}>Annuler</button>
          <button type="button" className="add-modal-submit-btn" onClick={onConfirm} disabled={importing || !aImporter}>
            {importing ? 'Import...' : `Importer ${pluriel(aImporter, 'intervention')}`}
          </button>
        </>
      }
    >
      <div className="itv-import-kpis">
        <div className="itv-kpi"><span>Lignes lues</span><strong>{total}</strong></div>
        <div className="itv-kpi itv-kpi--success"><span>À importer</span><strong>{aImporter}</strong></div>
        <div className="itv-kpi"><span>Doublons ignorés</span><strong>{doublons}</strong></div>
        <div className="itv-kpi itv-kpi--danger"><span>Erreurs</span><strong>{erreurs}</strong></div>
      </div>

      <p className="itv-hint">
        Sans technicien dans le fichier, vous êtes enregistré comme technicien (origine « Import »).
        L'utilisateur du poste prime sur la colonne Utilisateur. Les tickets cités sont liés, jamais clôturés. Les lignes en erreur ou en doublon ne sont pas importées :
        corrigez le fichier et relancez l'import si besoin.
      </p>

      {lignes.length > 0 && (
        <div className="itv-import-table-wrap">
          <table className="itv-import-table">
            <thead>
              <tr><th scope="col">Ligne</th><th scope="col">Statut</th><th scope="col">Détail</th></tr>
            </thead>
            <tbody>
              {lignes.map(l => (
                <tr key={l.ligne}>
                  <td className="itv-num">{l.ligne}</td>
                  <td><span className={`itv-type ${toneClass(STATUTS[l.statut].tone)} tone-chip`}>{STATUTS[l.statut].label}</span></td>
                  <td>{l.messages.map(m => <div key={m}>{m}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppModal>
  );
};

export default ImportInterventionsModal;
