/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = import.meta.dirname;
const sources = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
  .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

const matching = (pattern: RegExp, folder = '') =>
  sources.filter(({ path }) => path.startsWith(folder)).flatMap(({ path, text }) => (text.match(pattern) ?? []).map((found) => `${relative('.', path)} : ${found}`));

describe('règles du dépôt', () => {
  it('src/ui n’importe pas src/storage', () => expect(matching(/from '[^']*\/storage\/[^']*'/g, 'ui')).toEqual([]));
  it('src/ui n’importe pas src/sync', () => expect(matching(/from '[^']*\/sync\/[^']*'/g, 'ui')).toEqual([]));
  it('src/ui n’importe pas src/update', () => expect(matching(/from '[^']*\/update\/[^']*'/g, 'ui')).toEqual([]));
  it('src/update n’importe que src/domain', () => expect(matching(/from '\.\.\/(?!domain\/)[^']*'/g, 'update')).toEqual([]));
  it('src/sync n’importe que src/domain', () => expect(matching(/from '\.\.\/(?!domain\/)[^']*'/g, 'sync')).toEqual([]));
  it('src/storage n’importe que src/domain', () => expect(matching(/from '\.\.\/(?!domain\/)[^']*'/g, 'storage')).toEqual([]));
  it('le protocole ne dépend ni de React Native ni d’Expo', () =>
    expect(matching(/from '(?:react|expo|@expo)[^']*'/g, 'sync').map((found) => found.split(' : ')[0]).sort()).toEqual(['sync/androidTransport.ts', 'sync/expoCrypto.ts']));
  it('src/domain n’importe ni React, ni Expo, ni les autres dossiers', () =>
    expect(matching(/from '(?:react|expo|@expo|\.\.\/)[^']*'/g, 'domain')).toEqual([]));
  it('un appui qui change d’écran passe par go(), qui ignore le second appui', () =>
    expect(matching(/\bon[A-Z]\w*=\{\(\w*\) => router\.\w+/g)).toEqual([]));
  it('l’appli tutoie', () => expect(matching(/(?<![\p{L}])(?:vous|votre|vos|(?!(?:chez|assez|nez|rez)(?!\p{L}))\p{L}+ez)(?!\p{L})/giu)).toEqual([]));
});
