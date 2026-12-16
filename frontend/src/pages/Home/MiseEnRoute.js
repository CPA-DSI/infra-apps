// Mise en route : les étapes à faire tant que l'application n'est pas prête.
// Les étapes se cochent d'après les données ; seule l'impression des étiquettes,
// que l'application ne peut pas constater, se confirme à la main.
import React from 'react';
import { Link } from 'react-router-dom';
import { FaCheck } from 'react-icons/fa';

const CLE_STOCKAGE = 'mise-en-route';

// Choix gardés dans ce navigateur ; sans stockage (navigation privée), ils durent
// le temps de la page.
export const lireChoix = () => {
  try {
    return JSON.parse(localStorage.getItem(CLE_STOCKAGE)) || {};
  } catch {
    return {};
  }
};

export const enregistrerChoix = (choix) => {
  try {
    localStorage.setItem(CLE_STOCKAGE, JSON.stringify(choix));
  } catch { /* stockage indisponible */ }
};

// faite : undefined si l'information n'a pas pu être chargée
export const etapesMiseEnRoute = ({ nbPostes, nbProduits, emailPret, etiquettesFaites }) => [
  { cle: 'compte', titre: 'Compte administrateur', detail: 'Votre compte est actif.', faite: true },
  {
    cle: 'materiels', titre: 'Importer les matériels', faite: nbPostes === undefined ? undefined : nbPostes > 0,
    detail: 'Fichier Excel. Crée aussi les locaux et les marques.',
    action: 'Importer', vers: '/Materiels?importer=1',
  },
  {
    cle: 'produits', titre: 'Importer le stock', faite: nbProduits === undefined ? undefined : nbProduits > 0,
    detail: 'Fichier Excel des mouvements. Crée aussi les produits.',
    action: 'Importer', vers: '/Mouvements?importer=1',
  },
  {
    cle: 'emails', titre: "Configurer l'envoi des e-mails", faite: emailPret,
    detail: "Sans boîte d'envoi, aucun e-mail de ticket ni d'alerte ne part.",
    action: 'Configurer', vers: '/EmailHome',
  },
  {
    cle: 'etiquettes', titre: 'Imprimer les étiquettes QR', faite: Boolean(etiquettesFaites),
    detail: nbPostes > 0 ? "Depuis l'adresse définitive de l'application." : "Après l'import des matériels.",
    action: 'Imprimer', vers: nbPostes > 0 ? '/Materiels?etiquettes=1' : null, manuelle: nbPostes > 0,
  },
];

// restantes : n'affiche que les étapes à faire, pour laisser la place aux tickets
const MiseEnRoute = ({ etapes, restantes = false, onEtiquettesFaites, onMasquer }) => {
  const faites = etapes.filter((e) => e.faite).length;
  const suivante = etapes.find((e) => e.faite === false && e.vers)?.cle;

  return (
    <section className="syn-carte" aria-labelledby="mer-titre">
      <div className="syn-liste-entete">
        <h2 id="mer-titre" className="syn-carte-titre">Mise en route</h2>
        <span className="mer-compte">{faites} {faites > 1 ? 'étapes faites' : 'étape faite'} sur {etapes.length}</span>
      </div>
      <progress className="mer-progression" value={faites} max={etapes.length} aria-label="Avancement de la mise en route" />
      <ol className="mer-etapes">
        {etapes.map((etape, i) => ({ ...etape, numero: i + 1 })).filter((e) => !restantes || !e.faite).map(({ cle, titre, detail, faite, action, vers, manuelle, numero }) => (
          <li key={cle} className={faite ? 'mer-etape mer-etape--faite' : 'mer-etape'}>
            <span className="mer-numero" aria-hidden="true">{faite ? <FaCheck /> : numero}</span>
            <span className="mer-texte">
              <strong>{titre}{faite && <span className="visually-hidden"> (fait)</span>}</strong>
              <span>{faite === undefined ? 'État indisponible pour le moment.' : detail}</span>
            </span>
            {!faite && (
              <span className="mer-actions">
                {manuelle && (
                  <button type="button" className="mer-bouton" onClick={onEtiquettesFaites} aria-label="Étiquettes : c'est fait">C&apos;est fait</button>
                )}
                {vers && (
                  <Link to={vers} className={cle === suivante ? 'mer-bouton mer-bouton--principal' : 'mer-bouton'} aria-label={`${action} : ${titre}`}>
                    {action}
                  </Link>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {onMasquer && <button type="button" className="mer-masquer" onClick={onMasquer}>Masquer la mise en route</button>}
    </section>
  );
};

export default MiseEnRoute;
