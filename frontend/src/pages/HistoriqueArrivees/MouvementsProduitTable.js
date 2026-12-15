// MouvementsProduitTable.js - Liste des mouvements d'un produit (entrées,
// entrées ajustement, sorties). Utilisée sur l'accueil (thème sombre) et dans
// l'historique d'un produit (thème clair).
import React from 'react';
import { TYPES_MOUVEMENT, quantiteSignee, dateFr, fmt } from './mouvementsProduits';
import './MouvementsProduitTable.css';

const LIBELLES = Object.fromEntries(TYPES_MOUVEMENT.map(t => [t.categorie, t.label]));

/**
 * @param {Array}   mouvements   Lignes de l'API (déjà filtrées), du plus récent au plus ancien.
 * @param {boolean} afficherStock Colonne « Stock après ».
 * @param {'sombre'|'clair'} theme
 * @param {string}  vide         Message quand la liste est vide.
 */
const MouvementsProduitTable = ({ mouvements, afficherStock = false, theme = 'clair', vide = 'Aucun mouvement.' }) => (
  <div className={`mpt-wrapper mpt-${theme}`}>
    <table className="mpt-table">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Type</th>
          <th scope="col" className="mpt-num">Qté</th>
          {afficherStock && <th scope="col" className="mpt-num">Stock après</th>}
          <th scope="col">Bénéficiaire</th>
          <th scope="col">Local</th>
          <th scope="col">Motif</th>
          <th scope="col">Saisi par</th>
        </tr>
      </thead>
      <tbody>
        {mouvements.length === 0 ? (
          <tr><td colSpan={afficherStock ? 8 : 7} className="mpt-vide">{vide}</td></tr>
        ) : mouvements.map(m => (
          <tr key={m.id_mouvement}>
            <td className="mpt-date">{dateFr(m.date_mouvement)}</td>
            <td><span className={`mpt-badge mpt-badge-${m.categorie}`}>{LIBELLES[m.categorie] || m.type_mouvement}</span></td>
            <td className={`mpt-num mpt-qte mpt-qte-${m.categorie}`}>{quantiteSignee(m.categorie, m.quantite)}</td>
            {afficherStock && <td className="mpt-num">{Number.isFinite(m.stock_apres) ? fmt(m.stock_apres) : '—'}</td>}
            <td>{m.nom_utilisateur || '—'}</td>
            <td>{m.local || '—'}</td>
            <td className="mpt-motif" title={m.motif || ''}>{m.motif || '—'}</td>
            <td className="mpt-sub">{m.nom_saisi_par || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export default MouvementsProduitTable;
