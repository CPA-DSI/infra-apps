// Support, vue d'ensemble : tickets résolus à temps, délai, tickets ouverts et
// utilisateurs bloqués, sur une période commune comparée à la précédente.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaSyncAlt } from 'react-icons/fa';
import { getInterventions, getTickets } from '../../services/api';
import { dureeJoursHeures } from '../../utils/delais';
import { filtrerSuivi } from '../../utils/suiviTickets';
import { PRIORITY_CONFIG } from '../Tickets/ticketConfig';
import BarresTickets from './BarresTickets';
import { PERIODES, bornesPeriode, resumeResolus, serieTickets } from './statsSupport';

const PRIORITES = ['URGENTE', 'HAUTE', 'MOYENNE', 'BASSE'];
const HAUTEUR_BARRES_PX = 180;
const jourUrl = (date) => date.format('YYYY-MM-DD');
const jourLong = (date, avecAnnee) => date.toDate().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: avecAnnee ? 'numeric' : undefined });
// « 25 min », « 2 h 05 »
const dureeMinutes = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`);

// Seules les interventions bloquantes sont demandées : leurs statistiques suffisent
const lireBlocages = async ({ debut, fin }) => (
  await getInterventions({ debut: jourUrl(debut), fin: jourUrl(fin), bloque: true })
).stats;

const Chiffre = ({ libelle, valeur, vers, children }) => (
  <li className="syn-carte sup-chiffre">
    <span className="sup-libelle">{vers ? <Link to={vers}>{libelle}</Link> : libelle}</span>
    <span className="sup-valeur">{valeur}</span>
    <span className="sup-detail">{children}</span>
  </li>
);

// ecart > 0 : hausse. mieux : sens favorable (« hausse » ou « baisse »)
const Ecart = ({ ecart, mieux, texte, avant }) => {
  if (ecart === 0) return <>Stable, {avant} avant</>;
  const favorable = (ecart > 0) === (mieux === 'hausse');
  return (
    <>
      <strong className={favorable ? 'sup-mieux' : 'sup-moins-bien'}>
        <span aria-hidden="true">{ecart > 0 ? '▲' : '▼'}</span>
        <span className="visually-hidden">{ecart > 0 ? 'Hausse de' : 'Baisse de'}</span> {texte}
      </strong>, {avant} avant
    </>
  );
};

const DetailATemps = ({ resume, avant }) => {
  if (resume.pourcentage === null) return 'Aucun ticket résolu';
  if (avant.pourcentage === null) return `${resume.aTemps} sur ${resume.suivis}`;
  const ecart = resume.pourcentage - avant.pourcentage;
  return <Ecart ecart={ecart} mieux="hausse" texte={`${Math.abs(ecart)} point${Math.abs(ecart) > 1 ? 's' : ''}`} avant={`${avant.pourcentage} %`} />;
};

const HEURE_MS = 3600 * 1000;
const DetailDelai = ({ resume, avant }) => {
  if (resume.delaiMoyen === null) return 'Aucun ticket résolu';
  if (avant.delaiMoyen === null) return 'De la création à la résolution';
  const difference = resume.delaiMoyen - avant.delaiMoyen;
  // Moins d'une heure d'écart : sans signification
  const ecart = Math.abs(difference) < HEURE_MS ? 0 : difference;
  return <Ecart ecart={ecart} mieux="baisse" texte={dureeJoursHeures(Math.abs(difference))} avant={dureeJoursHeures(avant.delaiMoyen)} />;
};

const DetailBlocages = ({ blocages }) => {
  if (blocages === undefined) return 'Chargement…';
  if (blocages === null) return 'Données indisponibles';
  const { actuels, avant } = blocages;
  return `Pendant ${dureeMinutes(actuels.temps_bloque)}, ${dureeMinutes(avant.temps_bloque)} avant`;
};

const ATempsParPriorite = ({ tickets, bornes }) => {
  const lignes = PRIORITES
    .map((priorite) => ({ priorite, ...resumeResolus(tickets.filter((t) => t.priorite === priorite), bornes) }))
    .filter(({ suivis }) => suivis > 0);
  return (
    <section className="syn-carte" aria-labelledby="sup-priorites">
      <h2 id="sup-priorites" className="syn-carte-titre">Résolus à temps par priorité</h2>
      {lignes.length === 0 && <p className="syn-vide">Aucun ticket résolu sur la période.</p>}
      <ul className="sup-priorites">
        {lignes.map(({ priorite, pourcentage, aTemps, suivis, delaiMoyen }) => (
          <li key={priorite}>
            <span className="sup-priorite-ligne">
              <span>{PRIORITY_CONFIG[priorite].label}</span>
              <span><strong>{pourcentage} %</strong> <span className="syn-detail">{aTemps} sur {suivis}</span></span>
            </span>
            <span className="sup-jauge" aria-hidden="true"><span style={{ width: `${pourcentage}%` }} /></span>
            {delaiMoyen !== null && <span className="syn-detail">En {dureeJoursHeures(delaiMoyen)} en moyenne</span>}
          </li>
        ))}
      </ul>
    </section>
  );
};

const SupportEnsemble = () => {
  const [cle, setCle] = useState('4-semaines');
  const [tickets, setTickets] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [chargement, setChargement] = useState(true);
  // undefined : en cours ; null : en échec
  const [blocages, setBlocages] = useState(undefined);
  const [lecture, setLecture] = useState(0);

  const periode = PERIODES.find((p) => p.cle === cle);
  // Recalculées à chaque lecture : la page peut rester ouverte après minuit
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bornes = useMemo(() => bornesPeriode(periode), [periode, lecture]);

  useEffect(() => {
    let annule = false;
    setChargement(true);
    getTickets()
      .then((liste) => { if (!annule) { setTickets(liste); setErreur(null); } })
      .catch((err) => { if (!annule) setErreur(err.message || 'Chargement impossible.'); })
      .finally(() => { if (!annule) setChargement(false); });
    return () => { annule = true; };
  }, [lecture]);

  useEffect(() => {
    let annule = false;
    setBlocages(undefined);
    Promise.all([lireBlocages(bornes), lireBlocages(bornes.precedente)])
      .then(([actuels, avant]) => { if (!annule) setBlocages({ actuels, avant }); })
      .catch(() => { if (!annule) setBlocages(null); });
    return () => { annule = true; };
  }, [bornes]);

  const rafraichir = useCallback(() => setLecture((n) => n + 1), []);

  const resume = tickets && resumeResolus(tickets, bornes);
  const avant = tickets && resumeResolus(tickets, bornes.precedente);
  const serie = tickets && serieTickets(tickets, periode);
  const ouverts = tickets && filtrerSuivi(tickets, 'OUVERTS').length;
  const enRetard = tickets && filtrerSuivi(tickets, 'EN_RETARD').length;

  return (
    <>
      <div className="syn-entete sup-entete">
        <p className="syn-date">Du {jourLong(bornes.debut, !bornes.debut.isSame(bornes.fin, 'year'))} au {jourLong(bornes.fin, true)}, comparé à la période précédente</p>
        <div className="syn-actions">
          <div className="sup-periodes" role="group" aria-label="Période">
            {PERIODES.map((p) => (
              <button key={p.cle} type="button" aria-pressed={p.cle === cle} onClick={() => setCle(p.cle)}>{p.libelle}</button>
            ))}
          </div>
          <button type="button" className="btn-refresh" onClick={rafraichir} disabled={chargement} title="Rafraîchir" aria-label="Rafraîchir">
            <FaSyncAlt aria-hidden="true" />
          </button>
        </div>
      </div>

      {erreur && <p className="syn-erreur" role="alert">{erreur}</p>}
      {!tickets && !erreur && <p className="syn-vide" role="status">Chargement…</p>}

      {tickets && (
        <>
          <ul className="sup-chiffres">
            <Chiffre libelle="Résolus à temps" valeur={resume.pourcentage === null ? '—' : `${resume.pourcentage} %`}>
              <DetailATemps resume={resume} avant={avant} />
            </Chiffre>
            <Chiffre libelle="Délai moyen de résolution" valeur={resume.delaiMoyen === null ? '—' : dureeJoursHeures(resume.delaiMoyen)}>
              <DetailDelai resume={resume} avant={avant} />
            </Chiffre>
            <Chiffre libelle="Tickets ouverts" valeur={ouverts} vers="/Tickets?suivi=OUVERTS">
              {enRetard > 0 ? <Link to="/Tickets?suivi=EN_RETARD" className="sup-moins-bien">dont {enRetard} hors délai</Link> : 'Aucun hors délai'}
            </Chiffre>
            <Chiffre
              libelle="Utilisateurs bloqués"
              valeur={blocages?.actuels.utilisateurs_bloques ?? '—'}
              vers={`/HistoriqueInterventions?debut=${jourUrl(bornes.debut)}&fin=${jourUrl(bornes.fin)}&bloque=1`}
            >
              <DetailBlocages blocages={blocages} />
            </Chiffre>
          </ul>

          <div className="syn-colonnes">
            <section className="syn-carte sup-serie" aria-labelledby="sup-serie">
              <h2 id="sup-serie" className="syn-carte-titre">Tickets par {periode.par}</h2>
              {serie.every(({ crees, resolus }) => crees + resolus === 0)
                ? <p className="syn-vide">Aucun ticket créé ni résolu sur la période.</p>
                : <BarresTickets points={serie} hauteur={HAUTEUR_BARRES_PX} />}
            </section>
            <ATempsParPriorite tickets={tickets} bornes={bornes} />
          </div>
        </>
      )}
    </>
  );
};

export default SupportEnsemble;
