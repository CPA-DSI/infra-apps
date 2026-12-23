// Dashboard Marques : les ordinateurs par marque, avec la marque en tête en
// bandeau. Un clic sur une marque affiche ses PC à côté du graphique.
// Les états, les équipes et le total du parc sont déjà dans Dashboard État PC,
// CountEquipe et Dashboard Parc (même onglet) : ils ne sont pas répétés ici.
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { FaLaptop, FaStar, FaTimes, FaExternalLinkAlt } from 'react-icons/fa';
import { fetchMarquesWithCount, fetchAllMateriels } from '../../services/api';
import './DashboardMarque.css';

// Au-delà, les plus petites marques sont regroupées dans « Autres »
export const MARQUES_AFFICHEES = 10;

const pourcentage = (n, total) => {
  if (total <= 0 || n <= 0) return '0 %';
  const p = (n / total) * 100;
  return p < 1 ? '< 1 %' : `${Math.round(p)} %`;
};

// Adresse du site de la marque, seulement si c'est un lien web
const lienWeb = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim() : null);

/**
 * Lignes du graphique : marques ayant au moins un PC, de la plus à la moins
 * utilisée, les suivantes regroupées dans « Autres ».
 */
export const repartitionMarques = (marques, max = MARQUES_AFFICHEES) => {
  const utilisees = (marques || [])
    .map(m => ({ id: m.id_marque, nom: m.nom_marque || 'Sans nom', n: Number(m.nombre_equipements) || 0, url: lienWeb(m.url) }))
    .filter(m => m.n > 0)
    .sort((a, b) => b.n - a.n);
  const total = utilisees.reduce((s, m) => s + m.n, 0);

  // « Autres » seulement s'il regroupe au moins 2 marques
  const lignes = (utilisees.length > max + 1 ? utilisees.slice(0, max) : utilisees)
    .map(m => ({ ...m, ids: [m.id] }));
  const reste = utilisees.slice(lignes.length);
  if (reste.length > 0) {
    lignes.push({
      nom: `Autres (${reste.length} marques)`,
      n: reste.reduce((s, m) => s + m.n, 0),
      ids: reste.map(m => m.id),
      url: null,
      autres: true,
    });
  }

  const plusGrand = Math.max(0, ...lignes.map(l => l.n));
  return {
    total,
    nbMarques: utilisees.length,
    premiere: utilisees[0] || null,
    deuxieme: utilisees[1] || null,
    lignes: lignes.map(l => ({
      ...l,
      part: pourcentage(l.n, total),
      largeur: plusGrand > 0 ? `${(l.n / plusGrand) * 100}%` : '0%',
    })),
  };
};

/** PC d'une ligne du graphique : postes réels (pas les fiches « Sans poste ») des marques de la ligne. */
export const pcsDeLaLigne = (materiels, ligne) => {
  const ids = new Set(ligne?.ids || []);
  return (materiels || [])
    .filter(m => !m.est_vide && ids.has(m.id_marque))
    .sort((a, b) => (a.code_pc || '').localeCompare(b.code_pc || '', 'fr', { numeric: true }));
};

const PanneauMarque = ({ ligne, pcs, chargement, erreur, onFermer, onReessayer }) => (
  <section className="dm-panneau" aria-label={`PC de la marque ${ligne.nom}`}>
    <div className="dm-panneau-entete">
      <h4 className="dm-panneau-titre">{ligne.nom} · {pcs ? pcs.length : ligne.n} PC</h4>
      <button type="button" className="dm-fermer" onClick={onFermer} aria-label="Fermer la liste des PC">
        <FaTimes aria-hidden="true" />
      </button>
    </div>

    {(!ligne.autres || ligne.url) && (
      <div className="dm-panneau-liens">
        {!ligne.autres && (
          <Link to={`/Materiels?marque=${encodeURIComponent(ligne.nom)}`} className="dm-lien dm-lien--principal">
            Ouvrir dans Matériels, filtré sur {ligne.nom}
          </Link>
        )}
        {ligne.url && (
          <a href={ligne.url} target="_blank" rel="noopener noreferrer" className="dm-lien">
            Site de {ligne.nom} <FaExternalLinkAlt aria-hidden="true" />
          </a>
        )}
      </div>
    )}

    {erreur ? (
      <div className="dm-panneau-etat">
        <p className="dm-muted">⚠️ {erreur}</p>
        <button type="button" className="dm-bouton" onClick={onReessayer}>Réessayer</button>
      </div>
    ) : chargement || !pcs ? (
      <p className="dm-muted dm-panneau-etat">Chargement des PC…</p>
    ) : pcs.length === 0 ? (
      <p className="dm-muted dm-panneau-etat">Aucun PC de cette marque.</p>
    ) : (
      <div className="dm-tableau-cadre">
        <table className="dm-tableau">
          <thead>
            <tr>
              <th scope="col">Code PC</th>
              <th scope="col">Utilisateur</th>
              <th scope="col">Équipe</th>
              <th scope="col">Local</th>
              <th scope="col">État</th>
            </tr>
          </thead>
          <tbody>
            {pcs.map(pc => (
              <tr key={pc.id_materiels}>
                <td>{pc.code_pc || '—'}</td>
                <td>{pc.utilisateur || '—'}</td>
                <td>{pc.equipe || '—'}</td>
                <td>{pc.nom_local || '—'}</td>
                <td>{pc.etat_pc || 'Non défini'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);

const DashboardMarque = () => {
  const [marques, setMarques] = useState([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState(null);
  const [miseAJour, setMiseAJour] = useState(null);

  // Ligne choisie (par son nom) et PC du parc, chargés au premier clic
  const [choix, setChoix] = useState(null);
  const [materiels, setMateriels] = useState(null);
  const [chargementPcs, setChargementPcs] = useState(false);
  const [erreurPcs, setErreurPcs] = useState(null);

  const chargerPcs = useCallback(async () => {
    setChargementPcs(true);
    setErreurPcs(null);
    try {
      setMateriels((await fetchAllMateriels()) || []);
    } catch (err) {
      console.error('Erreur chargement des PC par marque:', err);
      setErreurPcs(err.message || 'Erreur lors du chargement des PC');
    } finally {
      setChargementPcs(false);
    }
  }, []);

  const charger = useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      setMarques((await fetchMarquesWithCount()) || []);
      setMiseAJour(new Date());
    } catch (err) {
      console.error('Erreur chargement dashboard marques:', err);
      setErreur(err.message || 'Erreur lors du chargement des marques');
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const rafraichir = () => {
    charger();
    // Les PC déjà chargés sont relus pour rester d'accord avec les nombres
    if (materiels || erreurPcs) chargerPcs();
  };

  const { total, nbMarques, premiere, deuxieme, lignes } = useMemo(() => repartitionMarques(marques), [marques]);

  const ligneChoisie = lignes.find(l => l.nom === choix) || null;
  const pcs = useMemo(
    () => (ligneChoisie && materiels ? pcsDeLaLigne(materiels, ligneChoisie) : null),
    [ligneChoisie, materiels]
  );

  const choisir = (ligne) => {
    if (ligne.nom === choix) {
      setChoix(null);
      return;
    }
    setChoix(ligne.nom);
    if (!materiels && !chargementPcs) chargerPcs();
  };

  if (erreur && marques.length === 0) {
    return (
      <div className="dash-card dash-card--state dm">
        <p className="dm-muted">⚠️ {erreur}</p>
        <button type="button" className="dm-bouton" onClick={charger}>Réessayer</button>
      </div>
    );
  }

  if (chargement && marques.length === 0) {
    return (
      <div className="dash-card dash-card--state dm">
        <p className="dm-muted">Chargement des marques…</p>
      </div>
    );
  }

  return (
    <div className={`dash-card dm${chargement ? ' is-chargement' : ''}`} aria-busy={chargement}>
      <div className="dash-header">
        <div className="dm-titre">
          <div className="dm-titre-icone" aria-hidden="true"><FaLaptop /></div>
          <div>
            <h3 className="dm-titre-texte">Dashboard Marques</h3>
            <p className="dash-subtitle">Analyse des ordinateurs par marque</p>
          </div>
        </div>
        <div className="dm-actions">
          {miseAJour && (
            <span className="dm-mise-a-jour">Mis à jour : {miseAJour.toLocaleTimeString('fr-FR')}</span>
          )}
          <button type="button" className="dm-bouton" onClick={rafraichir} disabled={chargement}>
            {chargement ? 'Chargement…' : 'Rafraîchir'}
          </button>
        </div>
      </div>

      {erreur && <p className="dm-muted dm-erreur-legere">⚠️ {erreur}</p>}

      {total === 0 ? (
        <p className="dm-muted dm-vide">Aucun PC rattaché à une marque.</p>
      ) : (
        <>
          <div className="dm-bandeau">
            <FaStar className="dm-bandeau-icone" aria-hidden="true" />
            <span className="dm-bandeau-libelle">Marque la plus utilisée</span>
            <span className="dm-bandeau-marque">{premiere.nom}</span>
            <span className="dm-bandeau-chiffre">
              {premiere.n} ordinateur{premiere.n > 1 ? 's' : ''} · {pourcentage(premiere.n, total)} du parc
            </span>
            {deuxieme && <span className="dm-bandeau-suite">devant {deuxieme.nom} ({deuxieme.n})</span>}
          </div>

          <div className={`dm-corps${ligneChoisie ? ' has-panneau' : ''}`}>
            <div className="dm-graphique">
              <p className="dm-resume">
                {total} PC · {nbMarques} {nbMarques > 1 ? 'marques' : 'marque'}
                <span className="dm-astuce"> · cliquez sur une marque pour voir ses PC</span>
              </p>
              <ul className="dm-barres" aria-label="Ordinateurs par marque">
                {lignes.map((l, i) => (
                  <li key={l.nom}>
                    <button
                      type="button"
                      className={`dm-ligne${i === 0 ? ' is-premiere' : ''}${l.autres ? ' is-autres' : ''}${l.nom === choix ? ' is-choisie' : ''}`}
                      onClick={() => choisir(l)}
                      aria-pressed={l.nom === choix}
                    >
                      <span className="dm-nom" title={l.nom}>{l.nom}</span>
                      <span className="dm-piste" aria-hidden="true">
                        <span className="dm-remplissage" style={{ width: l.largeur }} />
                      </span>
                      <span className="dm-nombre">{l.n}</span>
                      <span className="dm-part">{l.part}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {ligneChoisie && (
              <PanneauMarque
                ligne={ligneChoisie}
                pcs={pcs}
                chargement={chargementPcs}
                erreur={erreurPcs}
                onFermer={() => setChoix(null)}
                onReessayer={chargerPcs}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default DashboardMarque;
