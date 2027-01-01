import type { SqlDb } from './db';

/** On n’édite jamais une migration publiée : on en ajoute une à la fin. */
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

  -- seq garde l’ordre d’ajout, qui est l’ordre d’affichage.
  CREATE TABLE furniture (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    letter TEXT NOT NULL,
    name TEXT NOT NULL,
    zone TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('shelves', 'drawers')),
    slots INTEGER NOT NULL CHECK (slots >= 1),
    position REAL NOT NULL,
    deleted_at INTEGER
  );

  CREATE TABLE box (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    number INTEGER NOT NULL,
    name TEXT NOT NULL,
    furniture_id TEXT NOT NULL REFERENCES furniture (id),
    slot INTEGER NOT NULL,
    deleted_at INTEGER
  );

  -- category, dimensions et fractions découlent de name.
  CREATE TABLE item (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    dimensions TEXT NOT NULL,
    fractions TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('tool', 'supply', 'consumable')),
    stock TEXT NOT NULL CHECK (stock IN ('ok', 'low', 'out')),
    is_out INTEGER NOT NULL,
    furniture_id TEXT REFERENCES furniture (id),
    slot INTEGER,
    box_id TEXT REFERENCES box (id),
    deleted_at INTEGER,
    CHECK ((furniture_id IS NULL) = (slot IS NULL)),
    CHECK ((furniture_id IS NULL) <> (box_id IS NULL))
  );

  -- Une ligne par champ modifié ; value est du JSON.
  CREATE TABLE change (
    clock TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (clock, device_id, entity, entity_id, field)
  ) WITHOUT ROWID;
  `,
  // La photo en JSON ; l’image est un fichier. Les meubles d’avant n’ont ni photo ni ligne au journal : `defaults` y supplée.
  'ALTER TABLE furniture ADD COLUMN photo TEXT',
  // Le prêt en JSON, à côté de is_out. Un outil déjà sorti n’en a pas : on ne sait pas depuis quand.
  'ALTER TABLE item ADD COLUMN loan TEXT',
  `
  CREATE TABLE project (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    notes TEXT NOT NULL,
    done_at INTEGER,
    deleted_at INTEGER
  );

  -- parent_id et item_id peuvent désigner une ligne supprimée : l’affichage en tient compte.
  CREATE TABLE step (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES project (id),
    parent_id TEXT,
    name TEXT NOT NULL,
    note TEXT NOT NULL,
    is_done INTEGER NOT NULL,
    position REAL NOT NULL,
    deleted_at INTEGER
  );

  CREATE TABLE need (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    project_id TEXT NOT NULL REFERENCES project (id),
    name TEXT NOT NULL,
    item_id TEXT,
    quantity TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('missing', 'toBuy', 'here')),
    deleted_at INTEGER
  );
  `,
];

export async function migrate(db: SqlDb): Promise<void> {
  await db.transaction(async () => {
    const [{ user_version: current }] = await db.all<{ user_version: number }>('PRAGMA user_version');
    if (current > MIGRATIONS.length) {
      throw new Error('Cet inventaire a été créé par une version plus récente de Garage Map. Mets l’appli à jour.');
    }
    for (let version = current; version < MIGRATIONS.length; version++) {
      await db.exec(MIGRATIONS[version]);
      await db.exec(`PRAGMA user_version = ${version + 1}`);
    }
  });
}
