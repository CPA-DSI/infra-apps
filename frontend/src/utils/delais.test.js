import {
  dureeCourte, etatDelai, estEnRetard, comparerDelais, resolusATemps,
  joursAvantEcheance, echeanceAnnoncee, etatEcheance, comparerEcheances,
} from './delais';

const H = 60 * 60 * 1000;
const MAINTENANT = new Date('2026-12-16T10:00:00').getTime();
const ouvert = (heures, extra = {}) => ({ statut: 'EN_COURS', dateLimite: new Date(MAINTENANT + heures * H).toISOString(), ...extra });

describe('délais des tickets', () => {
  test('dureeCourte', () => {
    expect(dureeCourte(10)).toBe('1 min');
    expect(dureeCourte(5.9 * H)).toBe('5 h');
    expect(dureeCourte(50 * H)).toBe('2 j');
  });

  test('etatDelai : retard, reste, résolu, inconnu', () => {
    expect(etatDelai(ouvert(-50), MAINTENANT)).toEqual({ texte: 'Retard 2 j', tone: 'danger' });
    expect(etatDelai(ouvert(2), MAINTENANT)).toEqual({ texte: 'Reste 2 h', tone: 'warning' });
    expect(etatDelai(ouvert(30), MAINTENANT)).toEqual({ texte: 'Reste 1 j', tone: 'neutral' });
    expect(etatDelai({ statut: 'RESOLU', resoluDansDelai: true })).toEqual({ texte: 'À temps', tone: 'success' });
    expect(etatDelai({ statut: 'RESOLU', resoluDansDelai: null })).toBeNull();
    expect(etatDelai({ statut: 'NOUVEAU' })).toBeNull();
  });

  test('un ticket résolu n\'est jamais en retard', () => {
    expect(estEnRetard(ouvert(-5), MAINTENANT)).toBe(true);
    expect(estEnRetard(ouvert(-5, { statut: 'RESOLU' }), MAINTENANT)).toBe(false);
    expect(estEnRetard({ statut: 'NOUVEAU' }, MAINTENANT)).toBe(false);
  });

  test('comparerDelais : le plus en retard d\'abord, les résolus à la fin', () => {
    const tickets = [ouvert(1, { statut: 'RESOLU', id: 'resolu' }), ouvert(5, { id: 'reste' }), ouvert(-9, { id: 'retard' })];
    expect([...tickets].sort(comparerDelais).map((t) => t.id)).toEqual(['retard', 'reste', 'resolu']);
  });

  test('resolusATemps : 30 derniers jours seulement', () => {
    const resolu = (jours, resoluDansDelai) => ({
      statut: 'RESOLU', resoluDansDelai, fermeture: { dateFermeture: new Date(MAINTENANT - jours * 24 * H).toISOString() },
    });
    expect(resolusATemps([resolu(1, true), resolu(2, true), resolu(29, false), resolu(31, false), ouvert(1)], MAINTENANT))
      .toEqual({ total: 3, aTemps: 2, pourcentage: 67 });
    expect(resolusATemps([], MAINTENANT).pourcentage).toBeNull();
  });
});

describe('échéances des documents', () => {
  const JOUR = new Date('2026-12-16T15:00:00');
  test('jours restants, tonalité et documents à surveiller', () => {
    expect(joursAvantEcheance('2026-12-17T00:00:00.000Z', JOUR)).toBe(1);
    expect(etatEcheance('2026-12-16T00:00:00.000Z', JOUR)).toEqual({ texte: "Aujourd'hui", tone: 'danger' });
    expect(etatEcheance('2026-12-10', JOUR)).toEqual({ texte: 'Échu depuis 6 j', tone: 'danger' });
    expect(etatEcheance('2027-01-15', JOUR)).toEqual({ texte: 'Dans 30 j', tone: 'warning' });
    expect(etatEcheance('2027-12-16', JOUR).tone).toBe('neutral');
    expect(etatEcheance(null, JOUR)).toBeNull();
    expect(echeanceAnnoncee({ date_echeance: '2027-02-14' }, JOUR)).toBe(true);
    expect(echeanceAnnoncee({ date_echeance: '2027-02-15' }, JOUR)).toBe(false);
    expect(echeanceAnnoncee({}, JOUR)).toBe(false);
  });

  test('comparerEcheances : sans échéance à la fin', () => {
    const docs = [{ id: 1 }, { id: 2, date_echeance: '2027-02-01' }, { id: 3, date_echeance: '2027-01-01' }];
    expect([...docs].sort(comparerEcheances).map((d) => d.id)).toEqual([3, 2, 1]);
  });
});
