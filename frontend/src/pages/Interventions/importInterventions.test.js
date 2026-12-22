import * as XLSX from 'xlsx';
import {
  lireDate, lireDuree, lireOuiNon, lireLignesImport, lignesAEnvoyer, fusionnerApercu, MAX_LIGNES_IMPORT,
  OPTIONS_LECTURE_IMPORT,
} from './importInterventions';

// Ligne telle que la produit l'export de la page (XLSX.utils.sheet_to_json)
const ligneExport = (overrides = {}) => ({
  ID: 12,
  Date: '25/11/2026 08:44',
  Type: 'Dépannage',
  'Sous-type': 'Réseau / Connexion',
  Description: 'Wi-Fi qui se déconnecte',
  Solution: 'Pilote mis à jour',
  'Durée (hh:mm)': '00:23',
  Technicien: 'N°1',
  Matériel: 'PCP-HP-0302-RFC',
  Utilisateur: 'Avotra',
  Local: 'BNI',
  Ticket: 'TICK-2026-000090',
  'Clôture du ticket': 'Oui',
  Origine: 'Saisie',
  'Utilisateur bloqué': 'Oui',
  ...overrides,
});

describe('lireDate', () => {
  test('formats français, ISO et date Excel', () => {
    expect(lireDate('27/11/2026 15:35')).toBe('2026-11-27T15:35');
    expect(lireDate('7/1/2026')).toBe('2026-01-07T00:00');
    expect(lireDate('2026-11-27 09:05:00')).toBe('2026-11-27T09:05');
    // 27/11/2026 15:35 réenregistré par Excel
    expect(lireDate(46353 + (15 * 60 + 35) / 1440)).toBe('2026-11-27T15:35');
  });

  test('refuse une date impossible ou illisible', () => {
    expect(lireDate('31/02/2026 10:00')).toBeNull();
    expect(lireDate('27/11/2026 25:00')).toBeNull();
    expect(lireDate('hier')).toBeNull();
    expect(lireDate('')).toBeNull();
  });
});

describe('lireDuree', () => {
  test('hh:mm, heure Excel, minutes', () => {
    expect(lireDuree('00:30')).toBe(30);
    expect(lireDuree('12:00')).toBe(720);
    expect(lireDuree('1:15:00')).toBe(75);
    expect(lireDuree('1h30')).toBe(90);
    expect(lireDuree(0.5)).toBe(720); // 12:00 saisi dans Excel
    expect(lireDuree(45)).toBe(45);
    expect(lireDuree('')).toBeNull();
  });

  test('illisible : NaN', () => {
    expect(lireDuree('1:75')).toBeNaN();
    expect(lireDuree('une heure')).toBeNaN();
    expect(lireDuree('1:')).toBeNaN();
  });
});

test('lireOuiNon', () => {
  expect(lireOuiNon('Oui')).toBe(true);
  expect(lireOuiNon('x')).toBe(true);
  expect(lireOuiNon('Non')).toBe(false);
  expect(lireOuiNon('')).toBe(false);
  expect(lireOuiNon('peut-être')).toBeNull();
});

describe('lireLignesImport', () => {
  test('convertit une ligne de l\'export en données pour le serveur', () => {
    const { lignes } = lireLignesImport([ligneExport()]);
    expect(lignes[0]).toMatchObject({ ligne: 2, erreurs: [] });
    expect(lignes[0].avertissements).toEqual(['Clôture du ticket non reprise : le ticket est seulement lié.']);
    expect(lignes[0].donnees).toEqual({
      ligne: 2,
      id_intervention: 12,
      date_intervention: '2026-11-25T08:44',
      type: 'DEPANNAGE',
      sous_type: 'RESEAU_CONNEXION',
      description: 'Wi-Fi qui se déconnecte',
      solution: 'Pilote mis à jour',
      duree_minutes: 23,
      code_pc: 'PCP-HP-0302-RFC',
      local: 'BNI',
      ticket: 'TICK-2026-000090',
      utilisateur_bloque: true,
      technicien: 'N°1',
      utilisateur: 'Avotra',
      portee: 'POSTE',
      localisation: '',
      equipe: '',
    });
  });

  test('portée : libellé de l\'export converti, cible obligatoire, valeur inconnue refusée', () => {
    const { lignes } = lireLignesImport([
      ligneExport({ Portée: 'Équipe', Équipe: 'JURIDIQUE', Matériel: '' }),
      ligneExport({ Portée: 'Localisation', Localisation: '' }),
      ligneExport({ Portée: 'Globale' }),
      ligneExport({ Portée: 'Bâtiment' }),
      ligneExport({ Portée: 'Equipe', Équipe: '' }),
    ]);
    expect(lignes[0].donnees).toMatchObject({ portee: 'EQUIPE', equipe: 'JURIDIQUE' });
    expect(lignes[1].erreurs).toEqual(['Portée Localisation : la colonne Localisation est obligatoire.']);
    expect(lignes[2].donnees).toMatchObject({ portee: 'GLOBALE', localisation: '', equipe: '' });
    expect(lignes[3].erreurs).toEqual(['Portée « Bâtiment » inconnue (Poste, Localisation, Équipe ou Globale).']);
    expect(lignes[4].erreurs).toEqual(['Portée Équipe : la colonne Équipe est obligatoire.']);

    // « Salle » (ancien nom) est lu comme Localisation
    const { lignes: [salle] } = lireLignesImport([ligneExport({ Portée: 'Salle', Localisation: 'BNI1' })]);
    expect(salle.donnees).toMatchObject({ portee: 'LOCALISATION', localisation: 'BNI1', equipe: '' });
  });

  test('accepte un ancien export sans colonne ID et des en-têtes sans accents', () => {
    const { ID, ...sansId } = ligneExport({ Type: 'demenagement', 'Sous-type': '' });
    const { lignes } = lireLignesImport([{ ...sansId, Materiel: sansId.Matériel }]);
    expect(lignes[0].donnees).toMatchObject({ type: 'DEMENAGEMENT', sous_type: '' });
    expect(lignes[0].donnees.id_intervention).toBeUndefined();
  });

  test('signale les erreurs ligne par ligne et ignore les lignes vides', () => {
    const vide = Object.fromEntries(Object.keys(ligneExport()).map(k => [k, '']));
    const { lignes } = lireLignesImport([
      ligneExport({ Type: 'Réparation' }),
      vide,
      ligneExport({ 'Sous-type': 'Nouveau poste', 'Durée (hh:mm)': 'longtemps', Description: ' ' }),
      ligneExport({ Type: 'Préventif', 'Sous-type': 'Bureautique', 'Durée (hh:mm)': '09:00', 'Utilisateur bloqué': 'Non' }),
    ]);
    expect(lignes.map(l => l.ligne)).toEqual([2, 4, 5]);
    expect(lignes[0].erreurs).toEqual(['Type « Réparation » inconnu.']);
    expect(lignes[1].erreurs).toEqual([
      'Sous-type « Nouveau poste » inconnu pour Dépannage.',
      'Description manquante.',
      'Durée « longtemps » illisible (attendu hh:mm).',
    ]);
    expect(lignes[2].donnees).toMatchObject({ type: 'PREVENTIF', sous_type: '', duree_minutes: 540, utilisateur_bloque: false });
    expect(lignes[2].avertissements).toEqual(expect.arrayContaining([
      'Sous-type ignoré : le type Préventif n\'en a pas.',
      'Durée de 9 h : à vérifier.',
    ]));
    expect(lignesAEnvoyer(lignes).map(d => d.ligne)).toEqual([5]);
  });

  test('fichier inutilisable : vide, colonnes manquantes ou trop long', () => {
    expect(lireLignesImport([]).erreur).toMatch(/aucune ligne/);
    expect(lireLignesImport([{ Nom: 'x', Prix: 3 }]).erreur).toBe(
      'Colonnes obligatoires absentes : Date, Type, Description. Partez d\'un export de cette page.',
    );
    expect(lireLignesImport(Array.from({ length: MAX_LIGNES_IMPORT + 1 }, () => ligneExport())).erreur).toMatch(/2000 maximum/);
  });
});

test('fusionnerApercu : erreurs du fichier, réponse du serveur, avertissements', () => {
  const { lignes } = lireLignesImport([
    ligneExport({ Type: '' }),
    ligneExport({ 'Clôture du ticket': '' }),
    ligneExport({ Matériel: 'INCONNU' }),
    ligneExport(),
  ]);
  const apercu = fusionnerApercu(lignes, {
    lignes: [
      { ligne: 3, statut: 'ok' },
      { ligne: 4, statut: 'erreur', message: 'Matériel « INCONNU » introuvable.' },
      { ligne: 5, statut: 'doublon', message: 'Déjà présente (intervention n° 12).' },
    ],
  });
  // Avertissement renvoyé par le serveur ajouté à ceux du navigateur
  const avecServeur = fusionnerApercu(lignes.slice(3), {
    lignes: [{ ligne: 5, statut: 'ok', avertissements: ['Utilisateur « Avotra » ignoré : le poste PCP-HP-0302-RFC est attribué à 5 - Avotra.'] }],
  });
  expect(avecServeur.lignes[0]).toEqual({
    ligne: 5,
    statut: 'ok',
    messages: [
      'Clôture du ticket non reprise : le ticket est seulement lié.',
      'Utilisateur « Avotra » ignoré : le poste PCP-HP-0302-RFC est attribué à 5 - Avotra.',
    ],
  });

  expect(apercu).toEqual({
    total: 4,
    a_importer: 1,
    doublons: 1,
    erreurs: 2,
    lignes: [
      { ligne: 2, statut: 'erreur', messages: ['Type manquant.'] },
      { ligne: 4, statut: 'erreur', messages: ['Matériel « INCONNU » introuvable.'] },
      { ligne: 5, statut: 'doublon', messages: ['Déjà présente (intervention n° 12).'] },
    ],
  });
});
  it('garde le numéro de ligne Excel après des lignes vides (lecture avec OPTIONS_LECTURE_IMPORT)', () => {
    const entete = ['Date', 'Type', 'Description'];
    const feuille = XLSX.utils.aoa_to_sheet([
      entete,
      ['01/12/2026 08:00', 'Dépannage', 'ok'],
      [],
      [],
      ['01/12/2026 09:00', 'Dépannage', ''],
    ]);
    const { lignes } = lireLignesImport(XLSX.utils.sheet_to_json(feuille, OPTIONS_LECTURE_IMPORT));
    expect(lignes.map(l => l.ligne)).toEqual([2, 5]);
    expect(lignes[1].erreurs).toContain('Description manquante.');
  });

