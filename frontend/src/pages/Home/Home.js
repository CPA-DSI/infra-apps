import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { FaBoxes, FaClipboardCheck, FaCog, FaLaptopCode, FaTicketAlt } from 'react-icons/fa';
import { useAuth } from '../../contexts/AuthContext';
import UserDashboard from './UserDashboard';
import HomeSynthese from './HomeSynthese';
import '../../styles/dashboard.css';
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
import TicketChartCount from '../Tickets/TicketChartCount.js';
import DashboardInterventions from './DashboardInterventions.js';

// Onglets de tableaux de bord. Seul l'onglet ouvert est monté : il charge ses
// données à l'ouverture. Icônes : les mêmes que dans la barre du haut. « nu » : le tableau de bord porte déjà sa carte.
const ONGLETS = [
  { cle: 'support', libelle: 'Support', Icone: FaTicketAlt, tableaux: [{ Tableau: TicketChartCount }, { Tableau: DashboardInterventions }] },
  {
    cle: 'parc',
    libelle: 'Parc',
    Icone: FaLaptopCode,
    tableaux: [
      { Tableau: DashboardParc, nu: true },
      { Tableau: DashboardEtatPC, nu: true },
      { Tableau: DashboardDisques, nu: true },
      { Tableau: DashboardMarque, nu: true },
      { Tableau: DashboardEcran, nu: true },
      { Tableau: CountEquipe, nu: true, haut: true },
    ],
  },
  { cle: 'stock', libelle: 'Stock', Icone: FaBoxes, tableaux: [{ Tableau: DashboardHistoriqueChart }, { Tableau: DashboardMouvementsProduits }] },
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

      {onglet ? (
        <>
          <h1 className="visually-hidden">Tableaux de bord : {onglet.libelle}</h1>
          {onglet.tableaux.map(({ Tableau, nu, haut }, i) => (
            <div key={`${onglet.cle}-${i}`} className="home-grid">
              <div className={['home-card', nu && 'home-card--bare', haut && 'home-card--tall'].filter(Boolean).join(' ')}>
                <div className="home-card-content">
                  <Tableau />
                </div>
              </div>
            </div>
          ))}
        </>
      ) : <HomeSynthese />}
    </div>
  );
};

export default Home;
