// Accueil de la DSI : ce qui demande une action, sur un écran. Les tableaux de bord
// détaillés sont dans les autres onglets de la page (Home.js).
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaCheck, FaClock, FaExclamationTriangle, FaSyncAlt, FaTicketAlt, FaUserSlash } from 'react-icons/fa';
import {
  fetchDocuments, fetchEtatParc, fetchProduits, getDailyEmailConfig, getMonthlyEmailConfig, getTickets, getWeeklyEmailConfig,
} from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import AssignTicketModal from '../Tickets/AssignTicketModal';
import CloseTicketModal from '../Tickets/CloseTicketModal';
import { toneClass } from '../../utils/tones';
import { comparerEcheances, echeanceAnnoncee, etatEcheance, joursAvantEcheance } from '../../utils/delais';
import { filtrerSuivi } from '../../utils/suiviTickets';
import ActiviteSemaine from './ActiviteSemaine';
import TicketsAccueil from './TicketsAccueil';
import MiseEnRoute, { enregistrerChoix, etapesMiseEnRoute, lireChoix } from './MiseEnRoute';
import './HomeSynthese.css';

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

const Indicateur = ({ valeur, libelle, vers, tone, Icone }) => (
  <Link to={vers} className={`syn-indicateur ${tone && valeur > 0 ? toneClass(tone) : ''}`.trim()}>
    <span className="syn-indicateur-valeur">{valeur === 0 ? 'Aucun' : valeur ?? '—'}</span>{' '}
    <span className="syn-indicateur-libelle">{libelle}</span>
    <Icone className="syn-indicateur-icone" aria-hidden="true" />
  </Link>
);

/** Ligne d'un bloc de suivi : libellé cliquable, exemples dessous, nombre à droite. */
const LigneSuivi = ({ titre, detail, nombre, vers, tone }) => (
  <li>
    <span className="syn-ticket-texte">
      <Link to={vers}>{titre}</Link>
      {detail && <span className="syn-detail">{detail}</span>}
    </span>
    <span className={tone ? `syn-badge tone-chip ${toneClass(tone)}` : 'syn-nombre'}>{nombre}</span>
  </li>
);

const EXEMPLES_MAX = 3;
const exemples = (noms) => noms.slice(0, EXEMPLES_MAX).join(', ') + (noms.length > EXEMPLES_MAX ? '…' : '');
const nomPoste = (p) => p.code_pc || p.utilisateur || `Fiche ${p.id_materiels}`;
const sansExtension = (nomFichier) => nomFichier.replace(/\.[a-z0-9]{2,4}$/i, '');

// « 12 épuisés : Souris USB, Câble HDMI… »
const detailStock = (produits) => {
  const epuises = produits.filter((p) => (p.quantite_en_stock ?? 0) <= 0).length;
  const noms = exemples(produits.map((p) => p.nom_produit));
  return epuises ? `${epuises} ${accorder(epuises, 'épuisé', 'épuisés')} : ${noms}` : noms;
};

// La plus proche seulement : les autres sont dans le lien
const detailEcheances = ([proche]) => `${sansExtension(proche.nom_fichier)}, ${etatEcheance(proche.date_echeance).texte.toLowerCase()}`;

// Une échéance à une semaine ou dépassée empêche « Rien d'urgent »
const ECHEANCE_URGENTE_JOURS = 7;
const ECHEANCES_A_VENIR = 3;

const titrePage = ({ baseVide, calme, enRetard, aujourdhui, sansTechnicien }) => {
  if (baseVide) return 'Bienvenue, préparons votre parc';
  if (calme) return 'Bonjour';
  if (enRetard) return `${enRetard} ${accorder(enRetard, 'ticket', 'tickets')} hors délai à traiter`;
  if (aujourdhui) return `${aujourdhui} ${accorder(aujourdhui, 'ticket', 'tickets')} à finir aujourd'hui`;
  if (sansTechnicien) return `${sansTechnicien} ${accorder(sansTechnicien, 'ticket', 'tickets')} à prendre en charge`;
  return 'Bonjour, voici ce qui demande votre attention';
};

const HomeSynthese = () => {
  const { user } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [majA, setMajA] = useState(null);
  const [emailPret, setEmailPret] = useState(undefined);
  const [choix, setChoix] = useState(lireChoix);
  // Ticket en cours de prise en charge ou de clôture : { action: 'prendre' | 'resoudre', ticket }
  const [actionTicket, setActionTicket] = useState(null);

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
  const compter = (suivi) => tickets && filtrerSuivi(tickets, suivi).length;
  const enRetard = compter('EN_RETARD');
  const aujourdhui = compter('AUJOURDHUI');
  const sansTechnicien = compter('NON_ASSIGNES');
  const ouverts = compter('OUVERTS');
  // Repli [] : sans lui, une liste de produits absente ou illisible fait planter
  // tout l'accueil (stockBas.length plus bas), d'où une page blanche
  const stockBas = (tableau(donnees?.produits) ?? []).filter(estSousSeuil)
    .sort((a, b) => (a.quantite_en_stock ?? 0) - (b.quantite_en_stock ?? 0));
  const postes = tableau(donnees?.parc?.postes);
  const postesA = (priorite) => postes?.filter((p) => p.priorite === priorite) ?? [];
  const aRemplacer = postesA('remplacer');
  const datees = tableau(donnees?.documents)?.filter((d) => d.date_echeance).sort(comparerEcheances);
  const echeances = datees?.filter((d) => echeanceAnnoncee(d)) ?? [];
  const nbPostes = postes?.length;
  const nbProduits = tableau(donnees?.produits)?.length;
  const baseVide = [nbPostes, nbProduits, tickets?.length, tableau(donnees?.documents)?.length].every((n) => n === 0);
  const etapes = etapesMiseEnRoute({ nbPostes, nbProduits, emailPret, etiquettesFaites: choix.etiquettes });
  // Une étape à l'état inconnu (panne) ne fait pas réapparaître la mise en route
  const aPreparer = !choix.masquee && etapes.some((e) => e.faite === false);
  const incomplet = donnees && Object.values(donnees).some((valeur) => valeur === null);
  // « Rien d'urgent » ne s'affirme que si toutes les données ont été lues
  const calme = Boolean(donnees) && !baseVide && !incomplet
    && enRetard + aujourdhui + sansTechnicien + stockBas.length === 0
    && !echeances.some((d) => joursAvantEcheance(d.date_echeance) <= ECHEANCE_URGENTE_JOURS);

  const suiviParc = [
    stockBas?.length > 0 && { titre: 'Produits à commander', nombre: stockBas.length, detail: detailStock(stockBas), vers: '/ProduitLocaux', tone: 'warning' },
    echeances.length > 0 && { titre: 'Échéances sous 60 jours', nombre: echeances.length, detail: detailEcheances(echeances), vers: '/Documents?echeances=1', tone: 'warning' },
    aRemplacer.length > 0 && { titre: 'PC à remplacer', nombre: aRemplacer.length, detail: exemples(aRemplacer.map(nomPoste)), vers: '/Home?onglet=parc', tone: 'info' },
  ].filter(Boolean);

  const travauxDeFond = [
    { titre: 'PC à remplacer', nombre: aRemplacer.length, vers: '/Home?onglet=parc' },
    { titre: 'PC à passer sous Windows 11', nombre: postesA('migrer_win11').length, vers: '/Home?onglet=parc' },
    { titre: 'PC à remplacer ensuite', nombre: postesA('remplacer_ensuite').length, vers: '/Home?onglet=parc' },
    { titre: 'PC non compatibles Windows 11', nombre: postesA('non_compatible_win11').length, vers: '/Home?onglet=parc' },
    { titre: 'PC sans code, donc sans étiquette', nombre: postes?.filter((p) => !p.code_pc?.trim()).length, vers: '/Materiels?etiquettes=1' },
  ].filter(({ nombre }) => nombre > 0);

  const listeTickets = (titre) => (
    <TicketsAccueil
      titre={titre}
      tickets={tickets}
      idN={user?.id_n}
      onPrendre={(ticket) => setActionTicket({ action: 'prendre', ticket })}
      onResoudre={(ticket) => setActionTicket({ action: 'resoudre', ticket })}
    />
  );

  return (
    <section className="syn" aria-labelledby="syn-titre">
      <header className="syn-entete">
        <div>
          <h1 id="syn-titre" className="syn-titre">
            {titrePage({ baseVide, calme, enRetard, aujourdhui, sansTechnicien })}
          </h1>
          <p className="syn-date">
            {new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {majA && `, mis à jour à ${majA.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`}
          </p>
        </div>
        <div className="syn-actions">
        {donnees && !baseVide && (
          <>
            <Link to="/Materiels?importer=1" className="mer-bouton syn-action-import">Importer des matériels</Link>
            <Link to="/HistoriqueInterventions" state={{ nouvelleIntervention: {} }} className="mer-bouton">Nouvelle intervention</Link>
            <Link to="/Tickets?nouveau=1" className="mer-bouton mer-bouton--principal">Nouveau ticket</Link>
          </>
        )}
        <button type="button" className="btn-refresh" onClick={charger} disabled={chargement} title="Rafraîchir" aria-label="Rafraîchir">
          <FaSyncAlt aria-hidden="true" />
        </button>
        </div>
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
          {calme ? (
            <div className="syn-calme" role="status">
              <span className="syn-calme-icone" aria-hidden="true"><FaCheck /></span>
              <div>
                <h2 className="syn-calme-titre">Rien d&apos;urgent</h2>
                <p>
                  Aucun ticket hors délai, à finir aujourd&apos;hui ou sans technicien, aucun produit sous son seuil,
                  aucune échéance dans les {ECHEANCE_URGENTE_JOURS} jours.
                </p>
              </div>
            </div>
          ) : (
            <div className="syn-indicateurs">
              <Indicateur valeur={enRetard} tone="danger" Icone={FaExclamationTriangle} vers="/Tickets?suivi=EN_RETARD"
                libelle={accorder(enRetard, 'ticket hors délai', 'tickets hors délai')} />
              <Indicateur valeur={aujourdhui} tone="warning" Icone={FaClock} vers="/Tickets?suivi=AUJOURDHUI"
                libelle={accorder(aujourdhui, "ticket à finir aujourd'hui", "tickets à finir aujourd'hui")} />
              <Indicateur valeur={sansTechnicien} tone="info" Icone={FaUserSlash} vers="/Tickets?suivi=NON_ASSIGNES"
                libelle={accorder(sansTechnicien, 'ticket sans technicien', 'tickets sans technicien')} />
              <Indicateur valeur={ouverts} Icone={FaTicketAlt} vers="/Tickets?suivi=OUVERTS"
                libelle={accorder(ouverts, 'ticket ouvert', 'tickets ouverts')} />
            </div>
          )}

          {aPreparer && (
            <MiseEnRoute
              etapes={etapes}
              restantes
              onEtiquettesFaites={() => modifierChoix({ etiquettes: true })}
              onMasquer={() => modifierChoix({ masquee: true })}
            />
          )}

          {calme ? (<>
            {ouverts > 0 && listeTickets('Tickets en cours')}
            <div className="syn-trois">
              <ActiviteSemaine tickets={tickets} />
              <section className="syn-carte" aria-labelledby="syn-a-venir">
                <h2 id="syn-a-venir" className="syn-carte-titre">À venir</h2>
                {datees.length === 0 && <p className="syn-vide">Aucun document avec une échéance.</p>}
                {datees.length > 0 && (
                  <ul className="syn-lignes">
                    {datees.slice(0, ECHEANCES_A_VENIR).map((d) => (
                      <li key={d.id}>
                        <span>{sansExtension(d.nom_fichier)}</span>
                        <span className="syn-detail">{etatEcheance(d.date_echeance).texte.toLowerCase()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="syn-carte" aria-labelledby="syn-fond">
                <h2 id="syn-fond" className="syn-carte-titre">À avancer au calme</h2>
                {travauxDeFond.length === 0 && <p className="syn-vide">Le parc est à jour.</p>}
                <ul className="syn-lignes">{travauxDeFond.map((l) => <LigneSuivi key={l.titre} {...l} />)}</ul>
              </section>
            </div>
          </>) : (
            <div className="syn-colonnes">
              {listeTickets('À traiter en premier')}
              <div className="syn-pile">
                {tickets && <ActiviteSemaine tickets={tickets} />}
                <section className="syn-carte" aria-labelledby="syn-parc">
                  <h2 id="syn-parc" className="syn-carte-titre">Parc, stock et contrats</h2>
                  {suiviParc.length === 0 && (
                    <p className="syn-vide">{incomplet ? 'Données incomplètes.' : 'Rien à signaler.'}</p>
                  )}
                  <ul className="syn-lignes">
                    {suiviParc.map((l) => <LigneSuivi key={l.titre} {...l} />)}
                  </ul>
                </section>
              </div>
            </div>
          )}
          </>)}
        </>
      )}

      {actionTicket?.action === 'prendre' && (
        <AssignTicketModal
          ticket={actionTicket.ticket}
          technicienPropose={user?.id_n}
          onClose={() => setActionTicket(null)}
          onSuccess={charger}
        />
      )}
      {actionTicket?.action === 'resoudre' && (
        <CloseTicketModal
          show
          ticketId={actionTicket.ticket.idTicket}
          sousTitre={[actionTicket.ticket.numeroTicket, actionTicket.ticket.titre].filter(Boolean).join(' · ')}
          onClose={() => setActionTicket(null)}
          onSuccess={charger}
        />
      )}
    </section>
  );
};

export default HomeSynthese;
