-- Copie d’une base créée par la version 1.0.18 (version 2 du schéma). Ne pas modifier.
PRAGMA foreign_keys = OFF;
CREATE TABLE box (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    number INTEGER NOT NULL,
    name TEXT NOT NULL,
    furniture_id TEXT NOT NULL REFERENCES furniture (id),
    slot INTEGER NOT NULL,
    deleted_at INTEGER
  );
INSERT INTO "box" VALUES(1,'ancien-3',1,'Petit outillage','ancien-2',1,NULL);
CREATE TABLE change (
    clock TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (clock, device_id, entity, entity_id, field)
  ) WITHOUT ROWID;
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','kind','"shelves"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','letter','"A"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','name','"Armoire"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','photo','null');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','position','1');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','slots','4');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-2','zone','"Mur de gauche"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','box','ancien-3','name','"Petit outillage"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','box','ancien-3','number','1');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','box','ancien-3','place','{"furnitureId":"ancien-2","slot":1}');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','item','ancien-4','isOut','false');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','item','ancien-4','kind','"tool"');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','item','ancien-4','name','"Perceuse"');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','item','ancien-4','place','{"furnitureId":"ancien-2","slot":3}');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','item','ancien-4','stock','"ok"');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-5','isOut','false');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-5','kind','"tool"');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-5','name','"Douille de 12, carré 1/2"');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-5','place','{"boxId":"ancien-3"}');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-5','stock','"ok"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-6','isOut','false');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-6','kind','"consumable"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-6','name','"Colle à bois"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-6','place','{"furnitureId":"ancien-2","slot":4}');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-6','stock','"ok"');
INSERT INTO "change" VALUES('001700000007000.000000','ancien-1','item','ancien-4','isOut','true');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-5','isOut','true');
INSERT INTO "change" VALUES('001700000009000.000000','ancien-1','item','ancien-5','isOut','false');
INSERT INTO "change" VALUES('001700000010000.000000','ancien-1','item','ancien-6','stock','"low"');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','item','ancien-7','isOut','false');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','item','ancien-7','kind','"tool"');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','item','ancien-7','name','"Marteau"');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','item','ancien-7','place','{"furnitureId":"ancien-2","slot":2}');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','item','ancien-7','stock','"ok"');
INSERT INTO "change" VALUES('001700000012000.000000','ancien-1','item','ancien-7','isOut','true');
INSERT INTO "change" VALUES('001700000013000.000000','ancien-1','item','ancien-7','deletedAt','1700000013000');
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
  , photo TEXT);
INSERT INTO "furniture" VALUES(1,'ancien-2','A','Armoire','Mur de gauche','shelves',4,1.0,NULL,NULL);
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
INSERT INTO "item" VALUES(1,'ancien-4','Perceuse','tool','[]','[]','tool','ok',1,'ancien-2',3,NULL,NULL);
INSERT INTO "item" VALUES(2,'ancien-5','Douille de 12, carré 1/2','socket','[{"value":12,"unit":"mm"}]','["1/2"]','tool','ok',0,NULL,NULL,'ancien-3',NULL);
INSERT INTO "item" VALUES(3,'ancien-6','Colle à bois','glue','[]','[]','consumable','low',0,'ancien-2',4,NULL,NULL);
INSERT INTO "item" VALUES(8,'ancien-7','Marteau','tool','[]','[]','tool','ok',1,'ancien-2',2,NULL,1700000013000);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
INSERT INTO "meta" VALUES('device_id','ancien-1');
INSERT INTO "meta" VALUES('phone_id','telephone');
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('furniture',1);
INSERT INTO "sqlite_sequence" VALUES('box',1);
INSERT INTO "sqlite_sequence" VALUES('item',10);
PRAGMA user_version = 2;
PRAGMA foreign_keys = ON;
