// Disques SSD / HDD du parc, lus par le serveur dans les caractéristiques des PC.
// Même présentation que l'état du parc (styles dparc-*) : la barre de
// configuration, chaque carte et chaque barre de capacité sont cliquables.
// Comme dans Dashboard Marques, la liste des PC est cachée au départ : un clic
// l'affiche sous les graphiques, recliquer sur le même élément ou sur × la referme.

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { FaHdd, FaDatabase, FaExclamationTriangle, FaQuestionCircle, FaTimes } from 'react-icons/fa';
import { fetchDisques } from '../../services/api';
import './DashboardParc.css';
import './DashboardDisques.css';

// Deux couleurs de catégorie, distinctes des couleurs de priorité de l'état du parc.
export const COULEURS = { SSD: '#338ced', HDD: '#00a888' };

const COULEUR_ALERTE = '#fbb315';

// Configurations, dans l'ordre de la barre. « alerte » : PC à traiter (orange).
const CONFIGURATIONS = [
  { cle: 'ssd_seul', libelle: 'SSD seul', court: 'seul', couleur: COULEURS.SSD },
  { cle: 'ssd_hdd', libelle: 'SSD + HDD', court: '+ HDD', couleur: '#8fc0f7' },
  { cle: 'hdd_seul', libelle: 'HDD comme disque principal', Icone: FaDatabase, couleur: COULEUR_ALERTE, alerte: true,
    filtre: 'PC avec un HDD comme disque principal (sans SSD)' },
  { cle: 'inconnue', libelle: 'Disque non renseigné', Icone: FaQuestionCircle, couleur: '#94a3b8', alerte: true,
    filtre: 'PC dont le disque n\'est pas renseigné (fiche à compléter)' },
];

const filtreConfiguration = ({ cle, libelle, filtre }) => ({ type: 'configuration', valeur: cle, libelle: filtre ?? `PC en ${libelle}` });

const FILTRE_HDD = { type: 'hdd', libelle: 'PC avec un disque dur (données à récupérer avant remplacement)' };
const FILTRE_VERIFIER = { type: 'verifier', libelle: 'Capacités à vérifier' };
const FILTRE_SSD_PRINCIPAL = { type: 'ssd', libelle: 'PC avec un SSD comme disque principal' };

// Deux filtres désignent-ils le même élément cliqué ?
export const memeFiltre = (a, b) => Boolean(a && b) && a.type === b.type && a.valeur === b.valeur
  && a.disque === b.disque && a.rang === b.rang;

export const correspond = (filtre, pc) => {
  switch (filtre.type) {
    case 'ssd': return pc.ssd_go !== null;
    case 'hdd': return pc.hdd_go !== null;
    case 'verifier': return pc.a_verifier.length > 0;
    case 'configuration': return pc.configuration === filtre.valeur;
    case 'capacite': {
      const go = filtre.disque === 'SSD' ? pc.ssd_go : pc.hdd_go;
      const douteux = filtre.disque === 'SSD' ? pc.ssd_douteux : pc.hdd_douteux;
      // HDD : premier disque si le PC n'a pas de SSD, second disque sinon.
      const rang = filtre.disque === 'SSD' || pc.ssd_go === null ? 'premier' : 'second';
      return go === filtre.valeur && !douteux && rang === (filtre.rang ?? rang);
    }
    default: return true;
  }
};

export const libelleCapacite = (go) => {
  if (go === null || go === undefined) return '—';
  return go >= 1000 ? `${String(go / 1000).replace('.', ',')} To` : `${go} Go`;
};

const pourcentage = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

// « < 1 % » plutôt que « 0 % » quand il y a au moins un PC.
export const formatPart = (n, total) => {
  if (n > 0 && pourcentage(n, total) === 0) return '< 1 %';
  return `${pourcentage(n, total)} %`;
};

const libelleFiltreCapacite = (c) => {
  const capacite = libelleCapacite(c.capacite_go);
  if (c.type === 'SSD') return `PC avec un SSD de ${capacite}`;
  return c.rang === 'premier'
    ? `PC avec un HDD de ${capacite} comme disque principal (sans SSD)`
    : `PC avec un HDD de ${capacite} en second disque`;
};

const somme = (capacites) => capacites.reduce((n, c) => n + c.pc, 0);

// Barres d'un groupe de capacités : une ligne par capacité (libellé, barre à
// l'échelle de la plus grande du groupe, nombre et part), cliquable.
const BarresCapacites = ({ capacites, couleur, filtre, setFiltre }) => {
  const total = somme(capacites);
  const max = Math.max(1, ...capacites.map(c => c.pc));
  return (
    <div className="ddisq-barres">
      {capacites.map((c) => {
        const f = {
          type: 'capacite', disque: c.type, rang: c.rang, valeur: c.capacite_go, libelle: libelleFiltreCapacite(c),
        };
        const actif = memeFiltre(filtre, f);
        const libelle = libelleCapacite(c.capacite_go);
        return (
          <button
            key={`${c.type}-${c.rang}-${c.capacite_go}`}
            type="button"
            className={`ddisq-ligne${actif ? ' is-actif' : ''}`}
            onClick={() => setFiltre(f)}
            aria-pressed={actif}
            aria-label={`${c.type} ${c.rang === 'premier' ? 'premier' : 'second'} disque ${libelle} : ${c.pc} PC`}
          >
            <span className="ddisq-ligne-libelle">{libelle}</span>
            <span className="ddisq-ligne-piste">
              <span className="ddisq-ligne-barre" style={{ width: `${(c.pc / max) * 100}%`, background: couleur }} />
            </span>
            <span className="ddisq-ligne-valeur">{c.pc}</span>
            <span className="ddisq-ligne-part">{formatPart(c.pc, total)}</span>
          </button>
        );
      })}
    </div>
  );
};

const DashboardDisques = () => {
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [chargement, setChargement] = useState(true);
  // Élément cliqué ; null : liste des PC cachée
  const [filtre, setFiltreBrut] = useState(null);
  const setFiltre = useCallback(
    (f) => setFiltreBrut(actuel => (memeFiltre(actuel, f) ? null : f)),
    [],
  );

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      setDonnees(await fetchDisques());
    } catch (err) {
      setErreur(err.message || 'Impossible de charger les disques.');
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);


  const liste = useMemo(
    () => (filtre ? (donnees?.postes ?? []).filter(pc => correspond(filtre, pc)) : []),
    [donnees, filtre],
  );

  if (chargement) {
    return (
      <div className="dash-card dash-card--state dparc">
        <div className="dparc-spinner" aria-hidden="true" />
        <p className="dparc-muted">Comptage des disques en cours...</p>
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

  const totalPC = donnees?.total_pc ?? 0;
  if (totalPC === 0) {
    return (
      <div className="dash-card dash-card--state dparc">
        <FaHdd className="dparc-vide-icone" aria-hidden="true" />
        <p className="dparc-muted">Aucun PC dans l'inventaire.</p>
      </div>
    );
  }

  const groupe = (type, rang) => (donnees.capacites ?? []).filter(c => c.type === type && c.rang === rang);
  const capacitesSsd = groupe('SSD', 'premier');
  const capacitesHddPremier = groupe('HDD', 'premier');
  const capacitesHddSecond = groupe('HDD', 'second');
  const ssdPrincipal = donnees.configurations.ssd_seul + donnees.configurations.ssd_hdd;
  const estActif = (f) => memeFiltre(filtre, f);
  const nbAvecHdd = (donnees.postes ?? []).filter(pc => correspond(FILTRE_HDD, pc)).length;

  return (
    <div className="dash-card dparc ddisq">
      <div className="dash-header">
        <div className="dparc-titre">
          <div className="dparc-titre-icone" aria-hidden="true"><FaHdd /></div>
          <div>
            <div className="dparc-titre-ligne">
              <h3 className="dash-title">Disques SSD / HDD</h3>
              <span className="dparc-total" title={`${totalPC} PC analysés`}>
                <span className="dparc-total-valeur">{totalPC}</span>
                <span className="dparc-total-libelle">PC</span>
              </span>
            </div>
            <p className="dash-subtitle">Configuration des disques, lue dans les caractéristiques des PC</p>
          </div>
        </div>
      </div>

      {/* Configuration des PC : barre de répartition et cartes, cliquables */}
      <div className="dparc-section">
        <h4 className="dparc-section-titre">Configuration des PC</h4>
        <div className="dparc-barre ddisq-barre">
          {CONFIGURATIONS.filter(c => donnees.configurations[c.cle] > 0).map(c => {
            const f = filtreConfiguration(c);
            const n = donnees.configurations[c.cle];
            return (
              <button
                key={c.cle}
                type="button"
                className={`dparc-barre-segment ddisq-segment${estActif(f) ? ' is-actif' : ''}`}
                style={{ flexGrow: n, background: c.couleur }}
                title={`${c.libelle} : ${n} PC (${formatPart(n, totalPC)})`}
                aria-label={`Barre — ${c.libelle} : ${n} PC`}
                onClick={() => setFiltre(f)}
                aria-pressed={estActif(f)}
              />
            );
          })}
        </div>
        {/* Cartes par disque principal : elles totalisent 100 % du parc */}
        <div className="dparc-priorites">
          <div className={`dparc-priorite ddisq-carte-ssd${estActif(FILTRE_SSD_PRINCIPAL) ? ' is-actif' : ''}`}>
            <button
              type="button"
              className="ddisq-carte-principale"
              onClick={() => setFiltre(FILTRE_SSD_PRINCIPAL)}
              aria-pressed={estActif(FILTRE_SSD_PRINCIPAL)}
            >
              <FaHdd className="dparc-priorite-icone" style={{ color: COULEURS.SSD }} aria-hidden="true" />
              <span className="dparc-priorite-libelle">SSD comme disque principal</span>
              <span className="dparc-priorite-valeur">{ssdPrincipal}</span>
              <span className="dparc-priorite-part">{formatPart(ssdPrincipal, totalPC)}</span>
            </button>
            <div className="ddisq-puces">
              {CONFIGURATIONS.filter(c => c.court).map((c) => {
                const f = filtreConfiguration(c);
                return (
                  <button
                    key={c.cle}
                    type="button"
                    className={`ddisq-puce${estActif(f) ? ' is-actif' : ''}`}
                    onClick={() => setFiltre(f)}
                    aria-pressed={estActif(f)}
                    aria-label={`${c.libelle} : ${donnees.configurations[c.cle]} PC`}
                  >
                    <span className="ddisq-pastille" style={{ background: c.couleur }} aria-hidden="true" />
                    {c.court} <strong>{donnees.configurations[c.cle]}</strong>
                  </button>
                );
              })}
            </div>
          </div>
          {CONFIGURATIONS.filter(c => !c.court).map((c) => {
            const f = filtreConfiguration(c);
            const n = donnees.configurations[c.cle];
            const alerte = c.alerte && n > 0;
            return (
              <button
                key={c.cle}
                type="button"
                className={`dparc-priorite${estActif(f) ? ' is-actif' : ''}${alerte ? ' ddisq-config-alerte' : ''}`}
                onClick={() => setFiltre(f)}
                aria-pressed={estActif(f)}
              >
                <c.Icone className="dparc-priorite-icone" style={{ color: c.couleur }} aria-hidden="true" />
                <span className="dparc-priorite-libelle">{c.libelle}</span>
                <span className="dparc-priorite-valeur">{n}</span>
                <span className="dparc-priorite-part">{formatPart(n, totalPC)}</span>
              </button>
            );
          })}
        </div>
        {donnees.indicateurs.a_verifier > 0 && (
          <button
            type="button"
            className={`ddisq-principal ddisq-verifier-lien${estActif(FILTRE_VERIFIER) ? ' is-actif' : ''}`}
            onClick={() => setFiltre(FILTRE_VERIFIER)}
            aria-pressed={estActif(FILTRE_VERIFIER)}
          >
            <FaExclamationTriangle aria-hidden="true" />
            <span>Capacités à vérifier (fautes de frappe probables)</span>
            <strong>{donnees.indicateurs.a_verifier}</strong>
          </button>
        )}
      </div>

      {/* Capacités : premier disque (SSD, ou HDD sans SSD) et second disque (HDD), côte à côte */}
      <div className="ddisq-blocs">
        <div className="dparc-section">
          <h4 className="dparc-section-titre">
            Premier disque{' '}
            <span className="dparc-compte">({somme(capacitesSsd) + somme(capacitesHddPremier)} PC)</span>
          </h4>
          <p className="dparc-aide">Disque principal de chaque PC. Cliquez sur une ligne pour voir les PC.</p>

          <h5 className="ddisq-groupe-titre">
            <span className="ddisq-pastille" style={{ background: COULEURS.SSD }} aria-hidden="true" />
            SSD <span className="dparc-compte">({somme(capacitesSsd)} PC)</span>
          </h5>
          {capacitesSsd.length === 0
            ? <p className="dparc-muted">Aucun SSD renseigné.</p>
            : <BarresCapacites capacites={capacitesSsd} couleur={COULEURS.SSD} filtre={filtre} setFiltre={setFiltre} />}

          {donnees.configurations.hdd_seul > 0 && (
            <div className="ddisq-groupe-alerte">
              <h5 className="ddisq-groupe-titre">
                <span className="ddisq-pastille" style={{ background: COULEUR_ALERTE }} aria-hidden="true" />
                HDD — sans SSD <span className="dparc-compte">({somme(capacitesHddPremier)} PC)</span>
              </h5>
              <BarresCapacites capacites={capacitesHddPremier} couleur={COULEUR_ALERTE} filtre={filtre} setFiltre={setFiltre} />
            </div>
          )}
        </div>

        <div className="dparc-section">
          <h4 className="dparc-section-titre">
            <span className="ddisq-pastille" style={{ background: COULEURS.HDD }} aria-hidden="true" />
            Second disque — HDD <span className="dparc-compte">({somme(capacitesHddSecond)} PC)</span>
          </h4>
          <p className="dparc-aide">Disque dur ajouté au SSD. Cliquez sur une ligne pour voir les PC.</p>
          {capacitesHddSecond.length === 0
            ? <p className="dparc-muted">Aucun HDD en second disque.</p>
            : <BarresCapacites capacites={capacitesHddSecond} couleur={COULEURS.HDD} filtre={filtre} setFiltre={setFiltre} />}
        </div>
      </div>

      {/* Liste des PC de l'élément cliqué, cachée tant que rien n'est choisi */}
      {!filtre ? (
        <p className="dparc-aide ddisq-astuce">
          Cliquez sur une carte, la barre ou une capacité pour afficher la liste des PC
          {nbAvecHdd > 0 && (
            <>
              , ou{' '}
              <button type="button" className="ddisq-lien" onClick={() => setFiltre(FILTRE_HDD)}>
                voir les {nbAvecHdd} PC avec un disque dur
              </button>
            </>
          )}
          .
        </p>
      ) : (
      <section className="dparc-section ddisq-liste" aria-label={filtre.libelle}>
        <div className="ddisq-liste-entete">
          <h4 className="dparc-section-titre">
            {filtre.libelle} <span className="dparc-compte">({liste.length})</span>
          </h4>
          <button type="button" className="ddisq-fermer" onClick={() => setFiltreBrut(null)} aria-label="Fermer la liste des PC">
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
                  <th scope="col">SSD</th>
                  <th scope="col">HDD</th>
                  <th scope="col">Caractéristiques</th>
                </tr>
              </thead>
              <tbody>
                {liste.map(pc => (
                  <tr key={pc.id_materiels}>
                    <td>{pc.id_n ?? '—'}</td>
                    <td>{pc.id_n ? pc.utilisateur : 'En stock'}</td>
                    <td className="dparc-table-code">{pc.code_pc || '—'}</td>
                    <td>{pc.equipe || '—'}</td>
                    <td className="dparc-table-code">{libelleCapacite(pc.ssd_go)}</td>
                    <td className="dparc-table-code">{libelleCapacite(pc.hdd_go)}</td>
                    <td className="dparc-table-carac">
                      {pc.caracteristiques}
                      {pc.a_verifier.length > 0 && (
                        <div className="ddisq-verifier">
                          <FaExclamationTriangle aria-hidden="true" /> {pc.a_verifier.join(' · ')}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  );
};

export default DashboardDisques;
