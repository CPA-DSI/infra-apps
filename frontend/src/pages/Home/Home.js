import React from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FaBoxes, FaChartBar, FaClipboardCheck, FaCog, FaDesktop, FaExchangeAlt, FaHdd, FaHeartbeat,
  FaLaptop, FaLaptopCode, FaTags, FaTicketAlt, FaUsers,
} from 'react-icons/fa';
import { useAuth } from '../../contexts/AuthContext';
import UserDashboard from './UserDashboard';
import HomeSynthese from './HomeSynthese';
import '../../styles/dashboard.css';
import './HomeSynthese.css';
import './Home.css';
import DashboardMarque from './DashboardMarque.js';
import DashboardEcran from './DashboardEcran.js';
import DashboardParc from './DashboardParc.js';
import DashboardEtatPC from './DashboardEtatPC.js';
import DashboardDisques from './DashboardDisques.js';
import DashboardDocuments from './DashboardDocuments.js';
import CountEquipe from './CountEquipe.js';
import MailChartFromAPI from '../MailInfo/MailChartFromAPI.js';
import DashboardHistoriqueChart from '../HistoriqueArrivees/DashboardHistoriqueChart.js';
import DashboardMouvementsProduits from './DashboardMouvementsProduits.js';
import Support from './Support.js';

// Onglets de tableaux de bord. Seul l'onglet ouvert est monté : il charge ses
// données à l'ouverture. Icônes : les mêmes que dans la barre du haut. « nu » : le tableau de bord porte déjà sa carte.
// « Page » : l'onglet gère lui-même son titre et sa mise en page.
// « vues » : un seul tableau à la fois, choisi par des sous-onglets (?vue=…) ;
// la première vue (cle '') est celle par défaut.
// « anneeCommune » : l'année (?annee=…) est donnée à chaque vue, elle suit
// quand on change de tableau.
const ANNEE_COURANTE = new Date().getFullYear();

const ONGLETS = [
  { cle: 'support', libelle: 'Support', Icone: FaTicketAlt, Page: Support },
  {
    cle: 'parc',
    libelle: 'Parc',
    Icone: FaLaptopCode,
    vues: [
      { cle: '', libelle: 'État du parc', Icone: FaLaptop, Tableau: DashboardParc, nu: true },
      { cle: 'etat', libelle: 'État physique', Icone: FaHeartbeat, Tableau: DashboardEtatPC, nu: true },
      { cle: 'disques', libelle: 'Disques', Icone: FaHdd, Tableau: DashboardDisques, nu: true },
      { cle: 'marques', libelle: 'Marques', Icone: FaTags, Tableau: DashboardMarque, nu: true },
      { cle: 'ecrans', libelle: 'Écrans', Icone: FaDesktop, Tableau: DashboardEcran, nu: true },
      { cle: 'equipes', libelle: 'Par équipe', Icone: FaUsers, Tableau: CountEquipe, nu: true, haut: true },
    ],
  },
  {
    cle: 'stock',
    libelle: 'Stock',
    Icone: FaBoxes,
    anneeCommune: true,
    vues: [
      { cle: '', libelle: 'Bilan des arrivées', Icone: FaChartBar, Tableau: DashboardHistoriqueChart },
      { cle: 'mouvements', libelle: 'Mouvements par produit', Icone: FaExchangeAlt, Tableau: DashboardMouvementsProduits },
    ],
  },
  { cle: 'administration', libelle: 'Administration', Icone: FaCog, tableaux: [{ Tableau: MailChartFromAPI }, { Tableau: DashboardDocuments, nu: true }] },
];

const Home = () => {
  const { user } = useAuth();
  // Onglet dans l'adresse (/Home?onglet=parc) : gardé au rechargement, partageable
  const [searchParams, setSearchParams] = useSearchParams();

  if (user?.role === 'USER') {
    return <UserDashboard />;
  }

  const onglet = ONGLETS.find(({ cle }) => cle === searchParams.get('onglet'));
  // Vue inconnue ou absente : la première
  const vue = onglet?.vues && (onglet.vues.find(({ cle }) => cle === searchParams.get('vue')) ?? onglet.vues[0]);
  const tableaux = vue ? [vue] : onglet?.tableaux;

  // Année commune aux vues : absente ou invalide → année en cours (pas notée dans l'adresse)
  const anneeAdresse = Number(searchParams.get('annee'));
  const annee = onglet?.anneeCommune && Number.isInteger(anneeAdresse) && anneeAdresse > 1900 ? anneeAdresse : ANNEE_COURANTE;
  const adresse = (cleVue, an) => ({
    onglet: onglet.cle,
    ...(cleVue && { vue: cleVue }),
    ...(onglet.anneeCommune && an !== ANNEE_COURANTE && { annee: String(an) }),
  });
  const proprietes = onglet?.anneeCommune
    ? { annee, onAnneeChange: (an) => setSearchParams(adresse(vue.cle, an)) }
    : {};

  return (
    <div className="home-container">
      <nav className="home-onglets" aria-label="Tableaux de bord">
        {[{ cle: '', libelle: 'À traiter', Icone: FaClipboardCheck }, ...ONGLETS].map(({ cle, libelle, Icone }) => (
          <button
            key={cle}
            type="button"
            className="home-onglet"
            aria-current={cle === (onglet?.cle ?? '') ? 'page' : undefined}
            onClick={() => setSearchParams(cle ? { onglet: cle } : {})}
          >
            <Icone aria-hidden="true" /> {libelle}
          </button>
        ))}
      </nav>

      {onglet?.Page && <onglet.Page />}
      {tableaux && (
        <>
          <h1 className="visually-hidden">Tableaux de bord : {onglet.libelle}{vue ? ` — ${vue.libelle}` : ''}</h1>
          {vue && (
            <div className="home-vues" role="group" aria-label={`Tableaux de bord : ${onglet.libelle}`}>
              {onglet.vues.map(({ cle, libelle, Icone }) => (
                <button
                  key={cle}
                  type="button"
                  className="syn-filtre"
                  aria-pressed={cle === vue.cle}
                  onClick={() => setSearchParams(adresse(cle, annee))}
                >
                  <Icone aria-hidden="true" /> {libelle}
                </button>
              ))}
            </div>
          )}
          {tableaux.map(({ Tableau, nu, haut }, i) => (
            <div key={`${onglet.cle}-${vue?.cle ?? ''}-${i}`} className="home-grid">
              <div className={['home-card', nu && 'home-card--bare', haut && 'home-card--tall'].filter(Boolean).join(' ')}>
                <div className="home-card-content">
                  <Tableau {...proprietes} />
                </div>
              </div>
            </div>
          ))}
        </>
      )}
      {!onglet && <HomeSynthese />}
    </div>
  );
};

export default Home;
