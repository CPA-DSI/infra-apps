import dayjs from 'dayjs';
import { activiteSemaine } from './ActiviteSemaine';

const mercredi = dayjs('2026-12-16T10:00:00');
const cree = (date, dateFermeture) => ({ dateCreation: date, fermeture: dateFermeture ? { dateFermeture } : null });

test('compte les tickets créés et résolus de la semaine, par jour', () => {
  const jours = activiteSemaine([
    cree('2026-12-14T08:00:00', '2026-12-16T09:00:00'),
    cree('2026-12-14T23:30:00'),
    cree('2026-12-13T12:00:00', '2026-12-14T09:00:00'), // créé la semaine précédente
  ], mercredi);
  expect(jours.map(({ nom, crees, resolus }) => [nom, crees, resolus])).toEqual([
    ['Lundi', 2, 1], ['Mardi', 0, 0], ['Mercredi', 0, 1], ['Jeudi', 0, 0], ['Vendredi', 0, 0],
  ]);
  expect(jours.map((j) => j.aVenir)).toEqual([false, false, false, true, true]);
});

test('le dimanche appartient à la semaine qui se termine, affiché s\'il est actif', () => {
  const jours = activiteSemaine([cree('2026-12-20T09:00:00')], dayjs('2026-12-20T10:00:00'));
  expect(jours.map((j) => j.nom)).toEqual(['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Dimanche']);
});
