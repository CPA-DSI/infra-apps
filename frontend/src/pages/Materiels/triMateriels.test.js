import { stockEnDernier, trierMateriels } from './triMateriels';

const PC = [
  { id: 'S1', id_n: null, equipe: 'Stock', etat: 'Bon' },
  { id: 'A', id_n: 2, equipe: 'Transit', etat: 'Moyen' },
  { id: 'S2', id_n: null, equipe: 'Stock', etat: 'Moyen' },
  { id: 'B', id_n: 10, equipe: 'audit', etat: null },
  { id: 'C', id_n: 1, equipe: 'Élevage', etat: 'Bon' },
];
const ids = (lignes) => lignes.map((m) => m.id).join(' ');

test('sans tri : le stock à la fin, le reste dans l\'ordre reçu', () => {
  expect(ids(stockEnDernier(PC))).toBe('A B C S1 S2');
});

test('tri croissant ou décroissant : le stock reste à la fin', () => {
  const parEquipe = (m) => m.equipe;
  expect(ids(trierMateriels(PC, parEquipe, 'asc'))).toBe('B C A S1 S2');
  expect(ids(trierMateriels(PC, parEquipe, 'desc'))).toBe('A C B S1 S2');
  expect(ids(trierMateriels(PC, (m) => m.id_n, 'desc'))).toBe('B A C S1 S2');
});

test('valeurs vides après les autres ; le stock est trié lui aussi', () => {
  const parEtat = (m) => m.etat;
  expect(ids(trierMateriels(PC, parEtat, 'asc'))).toBe('C A B S1 S2');
  expect(ids(trierMateriels(PC, parEtat, 'desc'))).toBe('A C B S2 S1');
});
