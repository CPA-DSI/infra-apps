import { describe, it, expect, beforeEach } from 'vitest';
import { appliquerSociete, entetesSociete, lireChoixMemorise, memoriserChoix, CLE_STOCKAGE } from './societe';
import { ajouterSociete } from './api/client';

describe('société du sélecteur RFC / CPA', () => {
  beforeEach(() => {
    window.localStorage.clear();
    appliquerSociete('');
  });

  it("n'envoie aucun en-tête sous « Tous »", () => {
    expect(entetesSociete()).toEqual({});
    expect(ajouterSociete({ headers: {} }).headers).toEqual({});
  });

  it('ajoute X-Societe à chaque requête quand une société est choisie', () => {
    appliquerSociete('CPA');
    expect(ajouterSociete({ headers: { 'Content-Type': 'application/json' } }).headers)
      .toEqual({ 'Content-Type': 'application/json', 'X-Societe': 'CPA' });
  });

  it('ignore une valeur inconnue', () => {
    appliquerSociete('XYZ');
    expect(entetesSociete()).toEqual({});
  });

  it('mémorise le choix dans le navigateur, et l’oublie pour « Tous »', () => {
    memoriserChoix('RFC');
    expect(lireChoixMemorise()).toBe('RFC');
    memoriserChoix('');
    expect(window.localStorage.getItem(CLE_STOCKAGE)).toBeNull();
    expect(lireChoixMemorise()).toBe('');
  });
});
