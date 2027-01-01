import { describe, expect, it } from 'vitest';
import { isDevelopment, isNewer, readRelease } from './release';

const url = 'https://github.com/BadRom1/garage-map/releases/download/v1.0.40/garage-map-1.0.40.apk';
const answer = (patch: object = {}) => ({ tag_name: 'v1.0.40', draft: false, prerelease: false, assets: [{ browser_download_url: 'https://github.com/x.txt' }, { browser_download_url: url }], ...patch });

describe('numéros de version', () => {
  it.each([
    ['1.0.40', '1.0.36', true],
    ['1.0.100', '1.0.99', true],
    ['1.1.1', '1.0.99', true],
    ['2.0.1', '1.9.99', true],
    ['1.0.36', '1.0.36', false],
    ['1.0.36', '1.0.40', false],
    ['1.0.40', null, false],
    ['1.0.40', 'dev', false],
  ])('%s après %s : %s', (latest, current, expected) => expect(isNewer(latest, current)).toBe(expected));

  it('la CI numérote à partir de 1 : un zéro vient d’une compilation à la main', () => {
    expect(['1.0.0', null, 'dev', '1.0.36'].map(isDevelopment)).toEqual([true, true, true, false]);
  });
});

describe('réponse de GitHub', () => {
  it('donne la version et son APK', () => expect(readRelease(answer())).toEqual({ version: '1.0.40', url }));

  it.each([
    ['rien', null],
    ['une erreur', { message: 'API rate limit exceeded' }],
    ['un brouillon', answer({ draft: true })],
    ['un essai', answer({ prerelease: true })],
    ['un numéro inattendu', answer({ tag_name: 'test' })],
    ['pas d’APK', answer({ assets: [] })],
    ['un fichier venu d’ailleurs', answer({ assets: [{ browser_download_url: 'https://github.com/autre/garage-map/releases/download/v1.0.40/garage-map-1.0.40.apk' }] })],
    ['l’APK d’une autre version', answer({ assets: [{ browser_download_url: url.replaceAll('40', '39') }] })],
  ])('refuse %s', (_, json) => expect(readRelease(json)).toBeNull());
});
