// Tickets ouverts de l'accueil, du plus urgent au moins urgent : un technicien
// prend ou résout un ticket sans quitter la page.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { PRIORITY_CONFIG } from '../Tickets/ticketConfig';
import { toneClass } from '../../utils/tones';
import { comparerDelais, etatDelai } from '../../utils/delais';
import { estAFinirAujourdhui, filtrerSuivi } from '../../utils/suiviTickets';

const LIGNES_TICKETS = 8;

const FILTRES = [
  { suivi: 'OUVERTS', libelle: 'Tous', vide: 'Aucun ticket ouvert.' },
  { suivi: 'MES_TICKETS', libelle: 'Mes tickets', vide: 'Aucun ticket ouvert ne vous est assigné.' },
  { suivi: 'NON_ASSIGNES', libelle: 'Sans technicien', vide: 'Tous les tickets ouverts ont un technicien.' },
];

const nomTechnicien = (t, idN) => {
  if (Number(t.idAssigne) === Number(idN)) return 'Moi';
  return t.assigneA?.materiel?.utilisateur || t.nomAssigne || `N° ${t.idAssigne}`;
};

// Repère de couleur au bord de la ligne ; le badge du délai dit la même chose en texte
const classeUrgence = (t, delai) => {
  if (delai?.tone === 'danger') return 'syn-ticket--retard';
  return estAFinirAujourdhui(t) ? 'syn-ticket--aujourdhui' : '';
};

const LigneTicket = ({ ticket: t, idN, onPrendre, onResoudre }) => {
  const priorite = PRIORITY_CONFIG[t.priorite] || PRIORITY_CONFIG.MOYENNE;
  const delai = etatDelai(t);
  return (
    <li className={`syn-ticket ${classeUrgence(t, delai)}`.trim()}>
      <span className="syn-ticket-texte">
        <Link to={`/Tickets?ticket=${t.idTicket}`}>{t.titre}</Link>
        <span className="syn-detail">
          {[t.demandeur?.materiel?.utilisateur || t.nomDemandeur || 'Demandeur inconnu', t.materiels?.code_pc, t.materiels?.local?.nom_local].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="syn-ticket-description" title={t.description}>{t.description}</span>
      <span className="syn-ticket-etat">
        <span className={`syn-badge tone-chip ${toneClass(priorite.tone)}`}>{priorite.label}</span>
        {delai && <span className={`syn-badge tone-chip ${toneClass(delai.tone)}`}>{delai.texte}</span>}
      </span>
      <span className="syn-technicien">{t.idAssigne ? nomTechnicien(t, idN) : 'Sans technicien'}</span>
      {t.idAssigne ? (
        <button type="button" className="mer-bouton" onClick={() => onResoudre(t)} aria-label={`Résoudre : ${t.titre}`}>Résoudre</button>
      ) : (
        <button type="button" className="mer-bouton mer-bouton--principal" onClick={() => onPrendre(t)} aria-label={`Je prends : ${t.titre}`}>Je prends</button>
      )}
    </li>
  );
};

/** tickets = null : non chargés. */
const TicketsAccueil = ({ titre, tickets, idN, onPrendre, onResoudre }) => {
  const [suivi, setSuivi] = useState('OUVERTS');
  const filtre = FILTRES.find((f) => f.suivi === suivi);
  const lignes = tickets && filtrerSuivi(tickets, suivi, idN).sort(comparerDelais);

  return (
    <section className="syn-carte" aria-labelledby="tka-titre">
      <div className="syn-liste-entete">
        <h2 id="tka-titre" className="syn-carte-titre">{titre}</h2>
        {lignes?.length > 0 && (
          <Link to={`/Tickets?suivi=${suivi}`}>{lignes.length > LIGNES_TICKETS ? `Voir les ${lignes.length} tickets` : 'Ouvrir dans la liste'}</Link>
        )}
      </div>
      {!tickets && <p className="syn-vide">Données indisponibles.</p>}
      {tickets && (
        <div className="syn-filtres" role="group" aria-label="Filtrer les tickets">
          {FILTRES.map((f) => (
            <button key={f.suivi} type="button" className="syn-filtre" aria-pressed={f.suivi === suivi} onClick={() => setSuivi(f.suivi)}>
              {f.libelle} {filtrerSuivi(tickets, f.suivi, idN).length}
            </button>
          ))}
        </div>
      )}
      {lignes?.length === 0 && <p className="syn-vide">{filtre.vide}</p>}
      {lignes?.length > 0 && (
        <ul className="syn-lignes">
          {lignes.slice(0, LIGNES_TICKETS).map((t) => (
            <LigneTicket key={t.idTicket} ticket={t} idN={idN} onPrendre={onPrendre} onResoudre={onResoudre} />
          ))}
        </ul>
      )}
    </section>
  );
};

export default TicketsAccueil;
