import * as XLSX from 'xlsx';
import { parseExcelFile, toExportRow } from './useMaterielImportExport';

// Fichier Excel minimal (une feuille) construit en mémoire.
const fichierExcel = (lignes) => {
  const classeur = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(classeur, XLSX.utils.json_to_sheet(lignes), 'Materiels');
  const contenu = XLSX.write(classeur, { bookType: 'xlsx', type: 'array' });
  return { arrayBuffer: async () => contenu };
};

describe('Export matériels : mots de passe du PC', () => {
  test("l'export n'en contient pas", () => {
    const ligne = toExportRow({ id_n: 4, mdp_pc: 'x', mdp_admin: 'y', a_mdp_pc: true });
    expect(Object.keys(ligne).filter((c) => /password|mdp/i.test(c))).toEqual([]);
  });
});

describe('Import / export matériels : colonne « Système »', () => {
  test("l'export contient la colonne Système, juste avant Commentaire", () => {
    const ligne = toExportRow({ systeme: 'Windows 10', commentaire: 'RAS' });
    expect(ligne['Système']).toBe('Windows 10');
    const colonnes = Object.keys(ligne);
    expect(colonnes.indexOf('Système')).toBe(colonnes.indexOf('Commentaire') - 1);
  });

  test("l'import lit la colonne Système (ou OS), vide = null", async () => {
    const items = await parseExcelFile(fichierExcel([
      { 'N° Matricule': 1, Utilisateur: 'A', 'Système': 'Windows 11' },
      { 'N° Matricule': 2, Utilisateur: 'B', 'Système': '' },
    ]));
    expect(items.map(i => i.systeme)).toEqual(['Windows 11', null]);

    const avecOS = await parseExcelFile(fichierExcel([{ 'N° Matricule': 3, Utilisateur: 'C', OS: 'Win 10' }]));
    expect(avecOS[0].systeme).toBe('Win 10');
  });

  test("un fichier exporté se réimporte avec son système", async () => {
    const exporte = toExportRow({ id_n: 4, utilisateur: 'D', systeme: 'Windows 10' });
    const [item] = await parseExcelFile(fichierExcel([exporte]));
    expect(item.systeme).toBe('Windows 10');
  });
});
