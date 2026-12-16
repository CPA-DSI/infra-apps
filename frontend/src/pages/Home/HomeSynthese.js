// Accueil de la DSI : ce qui demande une action, sur un écran. Les tableaux de bord
// détaillés sont dans les autres onglets de la page (Home.js).
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaSyncAlt } from 'react-icons/fa';
import {
  fetchDocuments, fetchEtatParc, fetchProduits, getDailyEmailConfig, getMonthlyEmailConfig, getTickets, getWeeklyEmailConfig,
} from '../../services/api';
import { PRIORITY_CONFIG } from '../Tickets/ticketConfig';
import { toneClass } from '../../utils/tones';
import { comparerDelais, comparerEcheances, echeanceAnnoncee, estEnRetard, etatDelai, etatEcheance } from '../../utils/delais';
import { cheminPoste } from '../../utils/liensFiches';
import MiseEnRoute, { enregistrerChoix, etapesMiseEnRoute, lireChoix } from './MiseEnRoute';
import './HomeSynthese.css';

const LIGNES_TICKETS = 6;
const LIGNES_PAR_LISTE = 4;
const ACTUALISATION_MS = 5 * 60 * 1000;

// Même règle que le serveur (backend-Prisma/constants/seuilsAlerte.js)
const estSousSeuil = (p) => p.seuil_alerte !== null && p.seuil_alerte !== undefined
  && (p.quantite_en_stock ?? 0) <= p.seuil_alerte;

const accorder = (n, singulier, pluriel) => (n > 1 ? pluriel : singulier);

// Chaque source est chargée à part : une panne n'efface pas les autres chiffres.
const SOURCES = { tickets: getTickets, parc: () => fetchEtatParc(), produits: fetchProduits, documents: fetchDocuments };

// Une boîte d'envoi suffit, quel que soit le rapport où elle est saisie : même
// règle que le serveur (backend-Prisma/services/smtpService.js), mot de passe en plus.
const boiteEnvoiPrete = async () => {
  const configs = await Promise.all([getDailyEmailConfig(), getWeeklyEmailConfig(), getMonthlyEmailConfig()]);
  return configs.some((c) => Boolean(c?.email_exp && c.hasPassword));
};

const tableau = (valeur) => (Array.isArray(valeur) ? valeur : null);

const Indicateur = ({ valeur, libelle, vers, tone }) => (
  <Link to={vers} className={`syn-indicateur ${valeur > 0 ? toneClass(tone) : ''}`.trim()}>
    <span className="syn-indicateur-valeur">{valeur === 0 ? 'Aucun' : valeur ?? '—'}</span>{' '}
    <span className="syn-indicateur-libelle">{libelle}</span>
  </Link>
);

/** Liste courte : titre, nombre total et lien « Tout voir ». elements = null : non chargés. */
const Liste = ({ titre, elements, vers, vide, rendu }) => (
  <div className="syn-liste">
    <div className="syn-liste-entete">
      <h3 className="syn-liste-titre">{titre}{elements ? ` (${elements.length})` : ''}</h3>
      {elements?.length > 0 && <Link to={vers} aria-label={`${titre} : tout voir`}>Tout voir</Link>}
    </div>
    {!elements && <p className="syn-vide">Données indisponibles.</p>}
    {elements?.length === 0 && <p className="syn-vide">{vide}</p>}
    {elements?.length > 0 && <ul className="syn-lignes">{elements.slice(0, LIGNES_PAR_LISTE).map(rendu)}</ul>}
  </div>
);

const lignePoste = (p) => (
  <li key={p.id_materiels}>
    <Link to={cheminPoste(p)}>{p.code_pc || `Fiche ${p.id_materiels}`}</Link>
    <span className="syn-detail">{p.utilisateur}</span>
  </li>
);

const ligneProduit = (p) => (
  <li key={p.id_produit}>
    <span>{p.nom_produit}</span>
    <span className="syn-detail">
      {(p.quantite_en_stock ?? 0) <= 0 ? 'épuisé' : `${p.quantite_en_stock} en stock`}, seuil {p.seuil_alerte}
    </span>
  </li>
);

const ligneEcheance = (d) => (
  <li key={d.id}>
    <span>{d.nom_fichier}</span>
    <span className="syn-detail">{etatEcheance(d.date_echeance).texte.toLowerCase()}</span>
  </li>
);

const ligneTicket = (t) => {
  const priorite = PRIORITY_CONFIG[t.priorite] || PRIORITY_CONFIG.MOYENNE;
  const delai = etatDelai(t);
  return (
    <li key={t.idTicket} className="syn-ticket">
      <span className="syn-ticket-texte">
        <Link to={`/Tickets?ticket=${t.idTicket}`}>{t.titre}</Link>
        <span className="syn-detail">
          {t.demandeur?.materiel?.utilisateur || t.nomDemandeur || 'Demandeur inconnu'}
          {!t.idAssigne && ' · non assigné'}
        </span>
      </span>
      <span className={`syn-badge tone-chip ${toneClass(priorite.tone)}`}>{priorite.label}</span>
      {delai && <span className={`syn-badge syn-badge--delai tone-chip ${toneClass(delai.tone)}`}>{delai.texte}</span>}
    </li>
  );
};

const HomeSynthese = () => {
  const [donnees, setDonnees] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [majA, setMajA] = useState(null);
  const [emailPret, setEmailPret] = useState(undefined);
  const [choix, setChoix] = useState(lireChoix);

  const charger = useCallback(async () => {
    setChargement(true);
    const cles = Object.keys(SOURCES);
    const resultats = await Promise.allSettled(cles.map((cle) => SOURCES[cle]()));
    setDonnees(Object.fromEntries(cles.map((cle, i) => [cle, resultats[i].status === 'fulfilled' ? resultats[i].value : null])));
    setMajA(new Date());
    setChargement(false);
  }, []);

  // Chargement, puis actualisation régulière. Onglet caché : on attend son retour.
  useEffect(() => {
    let dernier = Date.now();
    const actualiser = () => {
      if (document.hidden || Date.now() - dernier < ACTUALISATION_MS) return;
      dernier = Date.now();
      charger();
    };
    charger();
    const minuterie = setInterval(actualiser, ACTUALISATION_MS);
    document.addEventListener('visibilitychange', actualiser);
    return () => {
      clearInterval(minuterie);
      document.removeEventListener('visibilitychange', actualiser);
    };
  }, [charger]);

  // Ne sert qu'à la mise en route : inutile une fois celle-ci masquée
  useEffect(() => {
    if (choix.masquee) return;
    boiteEnvoiPrete().then(setEmailPret, () => setEmailPret(undefined));
  }, [choix.masquee, majA]);

  const modifierChoix = (modification) => {
    const nouveau = { ...choix, ...modification };
    setChoix(nouveau);
    enregistrerChoix(nouveau);
  };

  const tickets = tableau(donnees?.tickets);
  const ouverts = tickets?.filter((t) => t.statut !== 'RESOLU').sort(comparerDelais);
  const enRetard = tickets?.filter((t) => estEnRetard(t)).length;
  const nouveaux = tickets?.filter((t) => t.statut === 'NOUVEAU').length;
  const stockBas = tableau(donnees?.produits)?.filter(estSousSeuil)
    .sort((a, b) => (a.quantite_en_stock ?? 0) - (b.quantite_en_stock ?? 0));
  const postes = (priorite) => tableau(donnees?.parc?.postes)?.filter((p) => p.priorite === priorite);
  const aRemplacer = postes('remplacer')?.length;
  const echeances = tableau(donnees?.documents)?.filter((d) => echeanceAnnoncee(d)).sort(comparerEcheances);
  const nbPostes = tableau(donnees?.parc?.postes)?.length;
  const nbProduits = tableau(donnees?.produits)?.length;
  const baseVide = [nbPostes, nbProduits, tickets?.length, tableau(donnees?.documents)?.length].every((n) => n === 0);
  const etapes = etapesMiseEnRoute({ nbPostes, nbProduits, emailPret, etiquettesFaites: choix.etiquettes });
  // Une étape à l'état inconnu (panne) ne fait pas réapparaître la mise en route
  const aPreparer = !choix.masquee && etapes.some((e) => e.faite === false);
  const incomplet = donnees && Object.values(donnees).some((valeur) => valeur === null);

  return (
    <section className="syn" aria-labelledby="syn-titre">
      <header className="syn-entete">
        <div>
          <h1 id="syn-titre" className="syn-titre">
            {baseVide ? 'Bienvenue, préparons votre parc' : 'Bonjour, voici ce qui demande votre attention'}
          </h1>
          <p className="syn-date">
            {new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {majA && `, mis à jour à ${majA.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`}
          </p>
        </div>
        <button type="button" className="btn-refresh" onClick={charger} disabled={chargement} title="Rafraîchir" aria-label="Rafraîchir">
          <FaSyncAlt aria-hidden="true" />
        </button>
      </header>

      {!donnees ? <p className="syn-vide" role="status">Chargement…</p> : (
        <>
          {incomplet && (
            <p className="syn-erreur" role="alert">Une partie des données n&apos;a pas pu être chargée. Rafraîchissez dans un instant.</p>
          )}

          {baseVide ? (
            <div className="mer-vide">
              <MiseEnRoute etapes={etapes} />
              <aside className="syn-carte">
                <h2 className="syn-carte-titre">Pourquoi cet écran est-il vide ?</h2>
                <p className="mer-explication">L&apos;application ne contient encore aucun PC, produit, ticket ni document.</p>
                <p className="mer-explication">Les tickets à traiter, le stock bas et les échéances s&apos;afficheront ici dès les premières données.</p>
              </aside>
            </div>
          ) : (<>
          <div className="syn-indicateurs">
            <Indicateur valeur={enRetard} tone="danger" vers="/Tickets?suivi=EN_RETARD"
              libelle={accorder(enRetard, 'ticket hors délai', 'tickets hors délai')} />
            <Indicateur valeur={nouveaux} tone="info" vers="/Tickets?statut=NOUVEAU"
              libelle={accorder(nouveaux, 'nouveau ticket', 'nouveaux tickets')} />
            <Indicateur valeur={aRemplacer} tone="warning" vers="/Home?onglet=parc" libelle="PC à remplacer" />
            <Indicateur valeur={stockBas?.length} tone="warning" vers="/ProduitLocaux"
              libelle={accorder(stockBas?.length, 'produit à commander', 'produits à commander')} />
          </div>

          {aPreparer && (
            <MiseEnRoute
              etapes={etapes}
              restantes
              onEtiquettesFaites={() => modifierChoix({ etiquettes: true })}
              onMasquer={() => modifierChoix({ masquee: true })}
            />
          )}

          <div className="syn-colonnes">
            <div className="syn-carte">
              <div className="syn-liste-entete">
                <h2 className="syn-carte-titre">À traiter en premier</h2>
                {ouverts?.length > 0 && <Link to="/Tickets">Tous les tickets</Link>}
              </div>
              {!ouverts && <p className="syn-vide">Données indisponibles.</p>}
              {ouverts?.length === 0 && <p className="syn-vide">Aucun ticket ouvert.</p>}
              {ouverts?.length > 0 && <ul className="syn-lignes">{ouverts.slice(0, LIGNES_TICKETS).map(ligneTicket)}</ul>}
            </div>

            <div className="syn-carte">
              <h2 className="syn-carte-titre">Parc, stock et contrats</h2>
              <div className="syn-listes">
                <Liste titre="Stock bas" elements={stockBas} vers="/ProduitLocaux"
                  vide="Aucun produit sous son seuil." rendu={ligneProduit} />
                <Liste titre="Échéances" elements={echeances} vers="/Documents?echeances=1"
                  vide="Aucune échéance sous 60 jours." rendu={ligneEcheance} />
                <Liste titre="À passer sous Windows 11" elements={postes('migrer_win11')} vers="/Home?onglet=parc"
                  vide="Aucun PC à migrer." rendu={lignePoste} />
                <Liste titre="À remplacer ensuite" elements={postes('remplacer_ensuite')} vers="/Home?onglet=parc"
                  vide="Aucun PC dans ce cas." rendu={lignePoste} />
              </div>
            </div>
          </div>
          </>)}
        </>
      )}
    </section>
  );
};

export default HomeSynthese;
