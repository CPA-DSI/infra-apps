import { dateDuJour } from './dateDuJour';

describe('dateDuJour', () => {
  test('renvoie la date locale au format AAAA-MM-JJ', () => {
    expect(dateDuJour(new Date(2026, 0, 5, 14, 0))).toBe('2026-01-05');
  });

  test('juste après minuit, donne le jour local et non la veille (date UTC)', () => {
    // 2 décembre, 00:30 heure locale. Dans un fuseau à l'est de l'UTC (Madagascar,
    // UTC+3), toISOString() donnerait encore le 1er décembre.
    const peuApresMinuit = new Date(2026, 11, 2, 0, 30);
    expect(dateDuJour(peuApresMinuit)).toBe('2026-12-02');
  });

  test('sans argument, utilise la date courante', () => {
    expect(dateDuJour()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
