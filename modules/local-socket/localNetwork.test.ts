/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const PERMISSION = 'ACCESS_LOCAL_NETWORK';

/** La cible vient de React Native, sauf si app.json en impose une (`expo-build-properties`). */
const target = Number(read('app.json').match(/"targetSdkVersion":\s*(\d+)/)?.[1] ?? read('node_modules/react-native/gradle/libs.versions.toml').match(/^targetSdk = "(\d+)"/m)?.[1]);

// Sans elle, Android 17 bloque la synchro d’une appli qui cible 37, et rien d’autre ne le signale. Que faire : docs/architecture.md, « Limites de la synchro ».
it('l’autorisation du réseau local est déclarée et demandée à partir de la cible 37, pas avant', () => {
  expect(target).toBeGreaterThan(0);
  const isDeclared = read('modules/local-socket/android/src/main/AndroidManifest.xml').includes(PERMISSION);
  const isRequested = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).some((path) => /\.tsx?$/.test(path) && read(join('src', path)).includes(PERMISSION));
  expect({ isDeclared, isRequested }).toEqual({ isDeclared: target >= 37, isRequested: target >= 37 });
});
