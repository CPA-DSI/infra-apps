import { pageDeRetour } from './pageDeRetour';

test('rend le chemin interne demandé, sinon l\'accueil', () => {
  expect(pageDeRetour({ retour: '/m/12' })).toBe('/m/12');
  expect(pageDeRetour({ retour: '/Tickets?ticket=4' })).toBe('/Tickets?ticket=4');
  ['//exemple.com', '/\\exemple.com', 'https://exemple.com', '', null, 12].forEach((retour) => {
    expect(pageDeRetour({ retour })).toBe('/Home');
  });
  expect(pageDeRetour(null)).toBe('/Home');
});
