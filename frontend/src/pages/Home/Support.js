// Onglet Support de l'accueil : vue d'ensemble des tickets, ou détail des interventions.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import DashboardInterventions from './DashboardInterventions';
import SupportEnsemble from './SupportEnsemble';
import './HomeSynthese.css';
import './Support.css';

const VUES = [{ cle: '', libelle: "Vue d'ensemble" }, { cle: 'interventions', libelle: 'Interventions' }];

const Support = () => {
  // Vue dans l'adresse (/Home?onglet=support&vue=interventions), comme les onglets
  const [searchParams, setSearchParams] = useSearchParams();
  const vue = searchParams.get('vue') === 'interventions' ? 'interventions' : '';

  return (
    <section className="syn" aria-labelledby="sup-titre">
      <header className="syn-entete sup-entete">
        <h1 id="sup-titre" className="syn-titre">Support</h1>
        <div className="sup-vues" role="group" aria-label="Vues du support">
          {VUES.map(({ cle, libelle }) => (
            <button
              key={cle}
              type="button"
              className="syn-filtre"
              aria-pressed={cle === vue}
              onClick={() => setSearchParams(cle ? { onglet: 'support', vue: cle } : { onglet: 'support' })}
            >
              {libelle}
            </button>
          ))}
        </div>
      </header>
      {vue ? <DashboardInterventions /> : <SupportEnsemble />}
    </section>
  );
};

export default Support;
