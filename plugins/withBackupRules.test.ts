import { describe, expect, it } from 'vitest';
import appConfig from '../app.json';
import { FILES, setAttributes } from './withBackupRules';

const includes = (xml: string) => [...xml.matchAll(/<(\w+) domain="file" path="(\w+)"( requireFlags="deviceToDeviceTransfer")? \/>/g)].map(([, tag, path, flag]) => `${tag} ${path}${flag ? ' (transfert)' : ''}`);
const section = (name: string) => FILES['xml/data_extraction_rules.xml'].split(`<${name}>`)[1].split(`</${name}>`)[0];

// Dès qu’un dossier est inclus, Android ne prend plus que ceux de la liste : ce qui n’y est pas, dont `local`, reste ici.
describe('sauvegarde automatique d’Android', () => {
  it('le nuage ne reçoit que la base', () => {
    expect(includes(section('cloud-backup'))).toEqual(['include SQLite']);
    expect(includes(FILES['xml/full_backup_content.xml'])).toEqual(['include SQLite']);
  });
  it('un transfert direct emporte aussi les photos', () => {
    expect(includes(section('device-transfer'))).toEqual(['include SQLite', 'include photos']);
    expect(includes(FILES['xml-v28/full_backup_content.xml'])).toEqual(['include SQLite', 'include photos (transfert)']);
  });
  it('le manifeste désigne ces règles, une seule fois', () => {
    const application = { $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } };
    const manifest = setAttributes(setAttributes({ manifest: { application: [application] } }));
    expect(manifest.manifest.application).toEqual([
      {
        $: { ...application.$, 'android:dataExtractionRules': '@xml/data_extraction_rules', 'android:fullBackupContent': '@xml/full_backup_content' },
        property: [{ $: { 'android:name': 'android.app.backup.PROPERTY_USE_RESTRICTED_BACKUP_MODE', 'android:value': 'true' } }],
      },
    ]);
    expect(appConfig.expo.plugins).toContain('./plugins/withBackupRules');
  });
});
