import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import UserDashboard from './UserDashboard';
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
import HistoriqueArriveesChart from '../HistoriqueArrivees/HistoriqueArriveesChart.js';
import DashboardHistoriqueChart from '../HistoriqueArrivees/DashboardHistoriqueChart.js';
import TicketChartCount from '../Tickets/TicketChartCount.js';
import DashboardInterventions from './DashboardInterventions.js';

const Home = () => {
  const { user } = useAuth();

  if (user?.role === 'USER') {
    return <UserDashboard />;
  }

  return (
    <div className="home-container">
      <div className="home-header">
        <div className="home-header-content">
          <div className="home-header-text">
            <h1 className="home-title">Tous les tableaux de bord</h1>
            <p className="home-subtitle">Visualisez les statistiques et indicateurs clés de votre infrastructure</p>
          </div>
        </div>
      </div>

      {/* 1. Support : demandes à traiter, puis travail réalisé */}
      <div className="home-grid">
        <div className="home-card">
          <div className="home-card-content">
            <TicketChartCount />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card">
          <div className="home-card-content">
            <DashboardInterventions />
          </div>
        </div>
      </div>

      {/* 2. Santé du parc : renouvellement et disques */}
      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardParc />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardEtatPC />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardDisques />
          </div>
        </div>
      </div>

      {/* 3. Composition du parc */}
      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardMarque />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardEcran />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card home-card--bare home-card--tall">
          <div className="home-card-content">
            <CountEquipe />
          </div>
        </div>
      </div>

      {/* 4. Stock : bilan des arrivées et sorties, puis détail des mouvements */}
      <div className="home-grid">
        <div className="home-card">
          <div className="home-card-content">
            <DashboardHistoriqueChart />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card">
          <div className="home-card-content">
            <HistoriqueArriveesChart compact />
          </div>
        </div>
      </div>

      {/* 5. Administration : emails et documents */}
      <div className="home-grid">
        <div className="home-card">
          <div className="home-card-content">
            <MailChartFromAPI />
          </div>
        </div>
      </div>

      <div className="home-grid">
        <div className="home-card home-card--bare">
          <div className="home-card-content">
            <DashboardDocuments />
          </div>
        </div>
      </div>
    </div>

  );
};

export default Home;

