import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Outlet, Navigate, useLocation } from 'react-router-dom';
import FixedNavbarWithLogo from './components/Navbar/FixedNavbarWithLogo';
import Footer from './components/Footer/Footer';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SocieteProvider, useSociete } from './contexts/SocieteContext';
import { BandeauSociete } from './components/SelecteurSociete/SelecteurSociete';
import { hasPermission, PERMISSIONS } from './config/api';
import ErreurAffichage from './components/ErreurAffichage';

const Login = lazy(() => import('./pages/auth/login'));
const FirstLoginPasswordChange = lazy(() => import('./pages/auth/FirstLoginPasswordChange'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const Home = lazy(() => import('./pages/Home/Home'));
const Materiels = lazy(() => import('./pages/Materiels/Materiels'));
const HistoriqueMateriel = lazy(() => import('./pages/HistoriqueMateriel/HistoriqueMateriel'));
const HistoriqueInterventions = lazy(() => import('./pages/Interventions/HistoriqueInterventions'));
const MailInfo = lazy(() => import('./pages/MailInfo/MailInfo'));
const Mouvements = lazy(() => import('./pages/Stock_info/Mouvements'));
const HistoriqueArrivees = lazy(() => import('./pages/HistoriqueArrivees/HistoriqueArrivees'));
const ProduitLocaux = lazy(() => import('./pages/ProduitLocaux/ProduitLocaux'));
const TicketList = lazy(() => import('./pages/Tickets/TicketList'));
const EmailHome = lazy(() => import('./pages/email/EmailHome'));
const FichePoste = lazy(() => import('./pages/FichePoste/FichePoste'));
const FicheEcran = lazy(() => import('./pages/FichePoste/FicheEcran'));
const Documents = lazy(() => import('./pages/Documents/Documents'));
const NotFound = lazy(() => import('./pages/NotFound/NotFound'));

const AppLayout = () => {
  const { isAuthenticated, isLoading, mustChangePassword } = useAuth();
  const { societe } = useSociete();
  const { pathname, search } = useLocation();
  // Page demandée (QR scanné, lien d'un e-mail) : ouverte après la connexion
  const state = { retour: `${pathname}${search}` };

  if (isLoading) {
    return <div>Chargement...</div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={state} replace />;
  }

  if (mustChangePassword) {
    return <Navigate to="/change-password" state={state} replace />;
  }

  return (
    <div className="app-shell">
      <FixedNavbarWithLogo />
      <main className="main-content-wrapper">
        <BandeauSociete />
        {/* Changer de société recharge la page affichée avec le nouveau filtre */}
        <Outlet key={societe || 'tous'} />
      </main>
      <Footer />
    </div>
  );
};

// Défense en profondeur : le backend est déjà censé filtrer par permission,
// mais on évite ici qu'une route sensible reste accessible par simple saisie d'URL.
const RequirePermission = ({ permission, children }) => {
  const { user } = useAuth();

  if (permission && !hasPermission(user?.role, permission)) {
    return <Navigate to="/Home" replace />;
  }

  return children;
};

const RootRedirect = () => {
  return <Navigate to="/login" replace />;
};

const PageFallback = () => <div>Chargement...</div>;

// Une erreur d'affichage n'efface plus toute l'application ; changer de page
// (nouvelle clé) retire le message d'erreur.
const ErreurParPage = ({ children }) => {
  const location = useLocation();
  return <ErreurAffichage key={location.pathname}>{children}</ErreurAffichage>;
};

function AppInner() {
  return (
    <Router>
      <div>
        <ErreurParPage>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<Login />} />
            <Route path="/change-password" element={<FirstLoginPasswordChange />} />

            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            <Route element={<AppLayout />}>
              <Route path="/Home" element={<Home />} />
              <Route
                path="/Materiels"
                element={<RequirePermission permission={PERMISSIONS.MATERIELS_READ}><Materiels /></RequirePermission>}
              />
              <Route
                path="/HistoriqueMateriel"
                element={<RequirePermission permission={PERMISSIONS.MATERIELS_READ}><HistoriqueMateriel /></RequirePermission>}
              />
              <Route
                path="/HistoriqueInterventions"
                element={<RequirePermission permission={PERMISSIONS.INTERVENTIONS_READ}><HistoriqueInterventions /></RequirePermission>}
              />
              <Route
                path="/MailInfo"
                element={<RequirePermission permission={PERMISSIONS.USERS_READ}><MailInfo /></RequirePermission>}
              />
              <Route
                path="/Mouvements"
                element={<RequirePermission permission={PERMISSIONS.STOCKS_READ}><Mouvements /></RequirePermission>}
              />
              <Route
                path="/HistoriqueArrivees"
                element={<RequirePermission permission={PERMISSIONS.STOCKS_READ}><HistoriqueArrivees /></RequirePermission>}
              />
              <Route
                path="/ProduitLocaux"
                element={<RequirePermission permission={PERMISSIONS.STOCKS_READ}><ProduitLocaux /></RequirePermission>}
              />
              <Route
                path="/m/:id"
                element={<RequirePermission permission={PERMISSIONS.MATERIELS_READ}><FichePoste /></RequirePermission>}
              />
              <Route
                path="/e/:id"
                element={<RequirePermission permission={PERMISSIONS.MATERIELS_READ}><FicheEcran /></RequirePermission>}
              />
              <Route
                path="/Tickets"
                element={<RequirePermission permission={PERMISSIONS.TICKETS_READ}><TicketList /></RequirePermission>}
              />
              <Route
                path="/EmailHome"
                element={<RequirePermission permission={PERMISSIONS.CONFIG_READ}><EmailHome /></RequirePermission>}
              />
              <Route
                path="/Documents"
                element={<RequirePermission permission={PERMISSIONS.DOCUMENTS_READ}><Documents /></RequirePermission>}
              />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
        </ErreurParPage>
      </div>
    </Router>
  );
}

function App() {
  return (
    <AuthProvider>
      <SocieteProvider>
        <AppInner />
      </SocieteProvider>
    </AuthProvider>
  );
}

export default App;
