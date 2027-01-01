const { mkdirSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/*
 * Ce qu’Android copie de lui-même. Dès qu’un dossier est inclus, tout le reste est exclu, dont `files/local` (la clé du groupe).
 * `domain="file"` est le dossier de `Paths.document` ; expo-sqlite met ses bases dans `files/SQLite`, pas dans le domaine `database`.
 * Le dossier entier, pour que le journal WAL suive la base.
 */
const DATABASE = '<include domain="file" path="SQLite" />';
const PHOTOS = '<include domain="file" path="photos" />';
const PHOTOS_TRANSFER_ONLY = '<include domain="file" path="photos" requireFlags="deviceToDeviceTransfer" />';

const xml = (root, lines) => `<?xml version="1.0" encoding="utf-8"?>\n<${root}>\n${lines.map((line) => `  ${line}\n`).join('')}</${root}>\n`;

/** Les photos restent hors du nuage : au-delà de 25 Mo, Android n’y copierait plus rien, pas même l’inventaire. */
const FILES = {
  // Android 12 et plus.
  'xml/data_extraction_rules.xml': xml('data-extraction-rules', [
    `<cloud-backup>${DATABASE}</cloud-backup>`,
    `<device-transfer>${DATABASE}${PHOTOS}</device-transfer>`,
  ]),
  // Android 9 à 11.
  'xml-v28/full_backup_content.xml': xml('full-backup-content', [DATABASE, PHOTOS_TRANSFER_ONLY]),
  // Avant, `requireFlags` fait échouer toute la sauvegarde.
  'xml/full_backup_content.xml': xml('full-backup-content', [DATABASE]),
};

const RESTRICTED_MODE = 'android.app.backup.PROPERTY_USE_RESTRICTED_BACKUP_MODE';

function setAttributes(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
  application.$['android:fullBackupContent'] = '@xml/full_backup_content';
  // Depuis Android 16, le système peut copier les fichiers sans arrêter l’appli. La base et son journal WAL doivent être copiés au repos.
  const others = (application.property ?? []).filter(({ $ }) => $['android:name'] !== RESTRICTED_MODE);
  application.property = [...others, { $: { 'android:name': RESTRICTED_MODE, 'android:value': 'true' } }];
  return manifest;
}

const withFiles = (config) =>
  withDangerousMod(config, [
    'android',
    (modConfig) => {
      for (const [path, content] of Object.entries(FILES)) {
        const file = join(modConfig.modRequest.platformProjectRoot, 'app/src/main/res', path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      return modConfig;
    },
  ]);

module.exports = (config) =>
  withAndroidManifest(withFiles(config), (modConfig) => {
    modConfig.modResults = setAttributes(modConfig.modResults);
    return modConfig;
  });
module.exports.FILES = FILES;
module.exports.setAttributes = setAttributes;
