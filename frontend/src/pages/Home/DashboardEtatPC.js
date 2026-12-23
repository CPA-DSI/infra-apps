// État physique des PC : répartition du champ « État PC » (etat_pc), croisée
// avec l'équipe, l'âge du PC (date_pc) et la batterie, calculée par le serveur.
// Chaque chiffre, case ou barre est cliquable et filtre la liste des PC ; le
// choix d'une équipe limite tout le tableau. Reprend la mise en page de
// DashboardParc (classes dparc-*) pour que les deux cartes se ressemblent.

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  FaHeartbeat, FaCheckCircle, FaThumbsUp, FaExclamationTriangle, FaExclamationCircle,
  FaTimesCircle, FaQuestionCircle, FaBatteryEmpty, FaClipboardList, FaTools, FaTimes,
} from 'react-icons/fa';
import { fetchEtatPhysique } from '../../services/api';
import './DashboardParc.css';
import './DashboardEtatPC.css';

// Couleurs fixes par état (mêmes tons que les pastilles de la page Matériels).
export const ETATS = [
  { cle: 'tres_bon', libelle: 'Très bon', couleur: '#0aac23', Icone: FaCheckCircle },
  { cle: 'bon', libelle: 'Bon', couleur: '#2f7fd8', Icone: FaThumbsUp },
  { cle: 'moyen', libelle: 'Moyen', couleur: '#fbb315', Icone: FaExclamationTriangle },
  { cle: 'mauvais', libelle: 'Mauvais', couleur: '#f18a59', Icone: FaExclamationCircle },
  { cle: 'hs', libelle: 'HS', couleur: '#dc3c3d', Icone: FaTimesCircle },
  { cle: 'non_renseigne', libelle: 'Non renseigné', couleur: '#94a3b8', Icone: FaQuestionCircle },
];
const ETAT_PAR_CLE = Object.fromEntries(ETATS.map(e => [e.cle, e]));

const FILTRE_INTERVENIR = { type: 'intervenir', libelle: 'PC à intervenir (HS ou en mauvais état)' };

const INDICATEURS = [
  { cle: 'hs', libelle: 'PC hors service', Icone: FaTimesCircle,
    filtre: { type: 'hors_service', libelle: 'PC hors service (HS, ou en stock en mauvais état)' } },
  { cle: 'mauvais', libelle: 'PC en mauvais état', Icone: FaExclamationCircle,
    filtre: { type: 'mauvais', libelle: 'PC affectés en mauvais état' } },
  { cle: 'batterie_hs', libelle: 'Batteries à remplacer', Icone: FaBatteryEmpty,
    filtre: { type: 'batterie', libelle: 'PC avec une batterie à remplacer (0H)' } },
  { cle: 'non_renseigne', libelle: 'État non renseigné', Icone: FaClipboardList,
    filtre: { type: 'etat', valeur: 'non_renseigne', libelle: 'PC dont l\'état n\'est pas renseigné' } },
];

const filtreEtat = (cle) => ({ type: 'etat', valeur: cle, libelle: `PC « ${ETAT_PAR_CLE[cle].libelle} »` });

// Deux filtres désignent-ils le même élément cliqué ?
export const memeFiltre = (a, b) => Boolean(a && b) && a.type === b.type && a.valeur === b.valeur
  && a.equipe === b.equipe && a.tranche === b.tranche;

export const correspond = (filtre, pc) => {
  switch (filtre.type) {
    case 'intervenir': return pc.etat === 'hs' || pc.etat === 'mauvais';
    case 'hors_service': return pc.hors_service === true;
    case 'mauvais': return pc.etat === 'mauvais' && !pc.hors_service;
    case 'etat': return pc.etat === filtre.valeur;
    case 'batterie': return pc.batterie === 'hs';
    case 'equipe': return (pc.equipe || 'Sans équipe') === filtre.equipe && pc.etat === filtre.valeur;
    case 'age': return pc.tranche_age === filtre.tranche;
    case 'age_etat': return pc.tranche_age === filtre.tranche && pc.etat === filtre.valeur;
    default: return true;
  }
};

const pourcentage = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

const couleurIndice = (v) => {
  if (v === null || v === undefined) return '#94a3b8';
  if (v >= 75) return '#0aac23';
  if (v >= 55) return '#fbb315';
  return '#dc3c3d';
};

// Fond d'une case du tableau équipes × état : plus foncé quand il y a plus de PC.
const fondCase = (couleur, n, max) => {
  if (!n || !max) return 'transparent';
  const alpha = Math.round((0.15 + (n / max) * 0.6) * 255).toString(16).padStart(2, '0');
  return `${couleur}${alpha}`;
};

const formatAge = (age) => (age === null || age === undefined ? '—' : `${String(age).replace('.', ',')} an${age >= 2 ? 's' : ''}`);

const Jauge = ({ valeur }) => {
  const r = 24;
  const c = 2 * Math.PI * r;
  const part = valeur ?? 0;
  return (
    <svg className="detat-jauge" viewBox="0 0 60 60" aria-hidden="true">
      <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(148,163,184,0.25)" strokeWidth="6" />
      <circle cx="30" cy="30" r={r} fill="none" stroke={couleurIndice(valeur)} strokeWidth="6" strokeLinecap="round"
        strokeDasharray={`${(c * part) / 100} ${c}`} transform="rotate(-90 30 30)" />
      <text x="30" y="35" textAnchor="middle">{valeur ?? '—'}</text>
    </svg>
  );
};

const DashboardEtatPC = () => {
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [chargement, setChargement] = useState(true);
  // Élément cliqué ; null : liste des PC cachée. Recliquer sur le même élément la referme.
  const [filtre, setFiltreBrut] = useState(null);
  const setFiltre = useCallback(
    (f) => setFiltreBrut(actuel => (memeFiltre(actuel, f) ? null : f)),
    [],
  );
  const [equipe, setEquipe] = useState('');
  // La réponse d'un ancien choix d'équipe, arrivée en retard, est ignorée.
  const demande = useRef(0);

  const charger = useCallback(async () => {
    const numero = ++demande.current;
    setChargement(true);
    setErreur(null);
    try {
      const resultat = await fetchEtatPhysique(equipe);
      if (numero === demande.current) setDonnees(resultat);
    } catch (err) {
      if (numero === demande.current) setErreur(err.message || 'Impossible de charger l\'état physique des PC.');
    } finally {
      if (numero === demande.current) setChargement(false);
    }
  }, [equipe]);

  useEffect(() => { charger(); }, [charger]);

  const liste = useMemo(
    () => (filtre ? (donnees?.postes ?? []).filter(pc => correspond(filtre, pc)) : []),
    [donnees, filtre],
  );

  if (chargement && !donnees) {
    return (
      <div className="dash-card dash-card--state dparc">
        <div className="dparc-spinner" aria-hidden="true" />
        <p className="dparc-muted">Analyse de l'état des PC en cours...</p>
      </div>
    );
  }

  if (erreur) {
    return (
      <div className="dash-card dash-card--state dparc">
        <p className="dparc-muted">⚠️ {erreur}</p>
        <button type="button" className="dparc-bouton" onClick={charger}>Réessayer</button>
      </div>
    );
  }

  const total = donnees?.total ?? 0;
  if (total === 0 && !equipe) {
    return (
      <div className="dash-card dash-card--state dparc">
        <FaHeartbeat className="dparc-vide-icone" aria-hidden="true" />
        <p className="dparc-muted">Aucun PC dans l'inventaire.</p>
      </div>
    );
  }

  const { indicateurs, par_etat: parEtat, par_equipe: parEquipe, par_age: parAge } = donnees;
  const estActif = (f) => memeFiltre(filtre, f);
  const maxCase = Math.max(0, ...parEquipe.flatMap(e => ETATS.map(s => e[s.cle])));
  const tranches = parAge;
  const maxTranche = Math.max(1, ...tranches.map(t => t.total));
  const vieux = parAge.find(t => t.tranche === 'plus_7');
  const vieuxAIntervenir = vieux ? vieux.hs + vieux.mauvais : 0;

  return (
    <div className={`dash-card dparc detat${chargement ? ' is-chargement' : ''}`} aria-busy={chargement}>
      <div className="dash-header">
        <div className="dparc-titre">
          <div className="dparc-titre-icone detat-titre-icone" aria-hidden="true"><FaHeartbeat /></div>
          <div>
            <div className="dparc-titre-ligne">
              <h3 className="dash-title">État physique des PC</h3>
              <span className="dparc-total" title={`${total} PC analysés`}>
                <span className="dparc-total-valeur">{total}</span>
                <span className="dparc-total-libelle">PC{equipe ? ` · ${equipe}` : ''}</span>
              </span>
            </div>
            <p className="dash-subtitle">
              Usure, batterie et âge{equipe ? `, analysés dans l'équipe ${equipe}` : ', d\'après le champ « État PC »'}
            </p>
          </div>
        </div>
        <label className="dparc-equipe">
          <span className="dparc-equipe-libelle">Équipe</span>
          <select className="dparc-equipe-select" value={equipe} onChange={(e) => setEquipe(e.target.value)}>
            <option value="">Tout le parc</option>
            {(donnees.equipes ?? []).map(nom => <option key={nom} value={nom}>{nom}</option>)}
          </select>
        </label>
      </div>

      {/* Chiffres clés */}
      <div className="dparc-indicateurs">
        <button
          type="button"
          className={`dparc-indicateur detat-indice${estActif(FILTRE_INTERVENIR) ? ' is-actif' : ''}`}
          onClick={() => setFiltre(FILTRE_INTERVENIR)}
          aria-pressed={estActif(FILTRE_INTERVENIR)}
          title="Moyenne des PC renseignés : Très bon 100, Bon 75, Moyen 50, Mauvais 25, HS 0"
        >
          <Jauge valeur={donnees.indice_sante} />
          <span className="detat-indice-texte">
            <span className="dparc-indicateur-libelle">Indice de santé</span>
            <span className="dparc-indicateur-part">{indicateurs.a_intervenir} PC à intervenir</span>
          </span>
        </button>
        {INDICATEURS.map(({ cle, libelle, Icone, filtre: f }) => (
          <button
            key={cle}
            type="button"
            className={`dparc-indicateur${estActif(f) ? ' is-actif' : ''}`}
            onClick={() => setFiltre(f)}
            aria-pressed={estActif(f)}
          >
            <Icone className="dparc-indicateur-icone" aria-hidden="true" />
            <span className="dparc-indicateur-valeur">{indicateurs[cle]}</span>
            <span className="dparc-indicateur-libelle">{libelle}</span>
            <span className="dparc-indicateur-part">
              {cle === 'batterie_hs'
                ? `${indicateurs.batterie_faible} autres faibles (moins de 30 mn)`
                : `${pourcentage(indicateurs[cle], total)} % du parc`
                  + (cle === 'hs' && indicateurs.hs_stock > 0 ? ` · dont ${indicateurs.hs_stock} en stock` : '')}
            </span>
          </button>
        ))}
      </div>

      {/* Répartition par état */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">Répartition par état physique</h4>
        <div className="dparc-barre detat-barre" role="img"
          aria-label={ETATS.map(e => `${e.libelle} : ${parEtat[e.cle]}`).join(', ')}>
          {ETATS.filter(e => parEtat[e.cle] > 0).map(e => (
            <div key={e.cle} className="dparc-barre-segment"
              style={{ flexGrow: parEtat[e.cle], background: e.couleur }}
              title={`${e.libelle} : ${parEtat[e.cle]} PC`} />
          ))}
        </div>
        <div className="dparc-priorites">
          {ETATS.map(e => {
            const f = filtreEtat(e.cle);
            const n = parEtat[e.cle];
            return (
              <button key={e.cle} type="button"
                className={`dparc-priorite${estActif(f) ? ' is-actif' : ''}`}
                onClick={() => setFiltre(f)} aria-pressed={estActif(f)}>
                <e.Icone className="dparc-priorite-icone" style={{ color: e.couleur }} aria-hidden="true" />
                <span className="dparc-priorite-libelle">{e.libelle}</span>
                <span className="dparc-priorite-valeur">{n}</span>
                <span className="dparc-priorite-part">{pourcentage(n, total)} %</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="detat-deux">
        {/* Équipes × état */}
        <div className="dparc-section">
          <h4 className="dparc-section-titre">Équipes × état</h4>
          <p className="dparc-aide">
            Plus la case est foncée, plus l'équipe a de PC dans cet état. Équipes de la moins bonne à la meilleure.
          </p>
          <div className="detat-matrice-conteneur">
            <table className="detat-matrice">
              <thead>
                <tr>
                  <th scope="col">Équipe</th>
                  {ETATS.map(e => <th key={e.cle} scope="col" title={e.libelle}>{e.libelle}</th>)}
                  <th scope="col">Indice</th>
                </tr>
              </thead>
              <tbody>
                {parEquipe.map(ligne => (
                  <tr key={ligne.equipe}>
                    <th scope="row">{ligne.equipe}</th>
                    {ETATS.map(e => {
                      const n = ligne[e.cle];
                      const actif = filtre?.type === 'equipe' && filtre.equipe === ligne.equipe && filtre.valeur === e.cle;
                      return (
                        <td key={e.cle}>
                          <button
                            type="button"
                            className={`detat-case${actif ? ' is-actif' : ''}`}
                            style={{ background: fondCase(e.couleur, n, maxCase) }}
                            disabled={!n}
                            aria-label={`${ligne.equipe} — ${e.libelle} : ${n} PC`}
                            onClick={() => setFiltre({
                              type: 'equipe', equipe: ligne.equipe, valeur: e.cle,
                              libelle: `${ligne.equipe} — ${e.libelle}`,
                            })}
                          >
                            {n || '·'}
                          </button>
                        </td>
                      );
                    })}
                    <td className="detat-indice-equipe" style={{ color: couleurIndice(ligne.indice) }}>
                      {ligne.indice ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* État selon l'âge */}
        <div className="dparc-section">
          <h4 className="dparc-section-titre">État selon l'âge du PC</h4>
          <p className="dparc-aide">
            Âge calculé depuis la « Date PC » ; les PC sans date sont comptés dans « 7 ans et plus ».
            Cliquez sur une tranche ou sur une portion de couleur pour voir les PC.
          </p>
          <div className="detat-ages">
            {tranches.map(t => {
              const actif = filtre?.type === 'age' && filtre.tranche === t.tranche;
              const choisirTranche = () => setFiltre({ type: 'age', tranche: t.tranche, libelle: `PC — ${t.libelle}` });
              return (
                <div key={t.tranche} className={`detat-age${actif ? ' is-actif' : ''}${t.total ? '' : ' is-vide'}`}>
                  <button type="button" className="detat-age-libelle" disabled={!t.total}
                    onClick={choisirTranche} aria-pressed={actif} aria-label={`${t.libelle} : ${t.total} PC`}>
                    {t.libelle}
                  </button>
                  <span className="detat-age-piste">
                    <span className="detat-age-barre" style={{ width: `${(t.total / maxTranche) * 100}%` }}>
                      {ETATS.filter(e => t[e.cle] > 0).map(e => {
                        const actifPortion = filtre?.type === 'age_etat' && filtre.tranche === t.tranche && filtre.valeur === e.cle;
                        return (
                          <button key={e.cle} type="button"
                            className={`detat-age-portion${actifPortion ? ' is-actif' : ''}`}
                            style={{ flexGrow: t[e.cle], background: e.couleur }}
                            title={`${e.libelle} : ${t[e.cle]} PC`}
                            aria-label={`${t.libelle} — ${e.libelle} : ${t[e.cle]} PC`}
                            aria-pressed={actifPortion}
                            onClick={() => setFiltre({
                              type: 'age_etat', tranche: t.tranche, valeur: e.cle,
                              libelle: `PC — ${t.libelle} — ${e.libelle}`,
                            })} />
                        );
                      })}
                    </span>
                  </span>
                  <button type="button" className="detat-age-total" disabled={!t.total}
                    onClick={choisirTranche} tabIndex={-1} aria-hidden="true">
                    {t.total}
                  </button>
                </div>
              );
            })}
          </div>
          {vieuxAIntervenir > 0 && (
            <p className="detat-constat">
              Les PC de 7 ans et plus regroupent {vieuxAIntervenir} des {indicateurs.a_intervenir} PC HS ou en mauvais état.
            </p>
          )}
        </div>
      </div>

      {/* Liste des PC de l'élément cliqué, cachée tant que rien n'est choisi (comme Dashboard Marques) */}
      {!filtre ? (
        <p className="dparc-aide detat-astuce">
          Cliquez sur l'indice, un chiffre clé, un état, une case ou une tranche d'âge pour afficher la liste des PC
          {indicateurs.a_intervenir > 0 && (
            <>
              , ou{' '}
              <button type="button" className="detat-lien" onClick={() => setFiltre(FILTRE_INTERVENIR)}>
                {indicateurs.a_intervenir > 1 ? `voir les ${indicateurs.a_intervenir} PC` : 'voir le PC'} à intervenir
              </button>
            </>
          )}
          .
        </p>
      ) : (
      <section className="dparc-section detat-liste" aria-label={filtre.libelle}>
        <div className="detat-liste-entete">
          <h4 className="dparc-section-titre">
            {filtre.libelle} <span className="dparc-compte">({liste.length})</span>
          </h4>
          <button type="button" className="detat-fermer" onClick={() => setFiltreBrut(null)} aria-label="Fermer la liste des PC">
            <FaTimes aria-hidden="true" />
          </button>
        </div>
        {liste.length === 0 ? (
          <p className="dparc-muted">Aucun PC dans cette catégorie.</p>
        ) : (
          <div className="dparc-table-conteneur">
            <table className="dparc-table">
              <thead>
                <tr>
                  <th scope="col">N°</th>
                  <th scope="col">Utilisateur</th>
                  <th scope="col">Code PC</th>
                  <th scope="col">Équipe</th>
                  <th scope="col">État</th>
                  <th scope="col">Âge</th>
                  <th scope="col">Batterie</th>
                  <th scope="col">Action conseillée</th>
                </tr>
              </thead>
              <tbody>
                {liste.map(pc => {
                  const e = ETAT_PAR_CLE[pc.etat];
                  return (
                    <tr key={pc.id_materiels}>
                      <td>{pc.id_n ?? '—'}</td>
                      <td>{pc.id_n ? pc.utilisateur : 'En stock'}</td>
                      <td className="dparc-table-code">{pc.code_pc || '—'}</td>
                      <td>{pc.equipe || '—'}</td>
                      <td>
                        <span className="dparc-pastille">
                          <e.Icone style={{ color: e.couleur }} aria-hidden="true" /> {e.libelle}
                        </span>
                      </td>
                      <td className="dparc-table-code">{formatAge(pc.age)}</td>
                      <td className={`dparc-table-code${pc.batterie ? ' detat-batterie-alerte' : ''}`}>
                        {pc.etat_batterie || '—'}
                      </td>
                      <td>
                        {pc.action
                          ? <span className="detat-action"><FaTools aria-hidden="true" /> {pc.action}</span>
                          : <span className="dparc-deduit">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
};

export default DashboardEtatPC;
