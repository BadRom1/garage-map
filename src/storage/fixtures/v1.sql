-- Copie d’une base créée par l’appli avant les photos (version 1 du schéma, commit cebbb64). Ne pas modifier.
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
INSERT INTO "box" VALUES(1,'ancien-5',1,'Chevilles','ancien-2',1,NULL);
CREATE TABLE change (
    clock TEXT NOT NULL,
    device_id TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (clock, device_id, entity, entity_id, field)
  ) WITHOUT ROWID;
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','kind','"shelves"');
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','letter','"A"');
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','name','"Armoire"');
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','position','1');
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','slots','4');
INSERT INTO "change" VALUES('001700000001000.000000','ancien-1','furniture','ancien-2','zone','"Mur de gauche"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','kind','"drawers"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','letter','"B"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','name','"Bloc à tiroirs"');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','position','2');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','slots','7');
INSERT INTO "change" VALUES('001700000002000.000000','ancien-1','furniture','ancien-3','zone','"Mur du fond"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','kind','"shelves"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','letter','"C"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','name','"Établi"');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','position','3');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','slots','2');
INSERT INTO "change" VALUES('001700000003000.000000','ancien-1','furniture','ancien-4','zone','"Mur du fond"');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','box','ancien-5','name','"Chevilles"');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','box','ancien-5','number','1');
INSERT INTO "change" VALUES('001700000004000.000000','ancien-1','box','ancien-5','place','{"furnitureId":"ancien-2","slot":1}');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-6','isOut','false');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-6','kind','"supply"');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-6','name','"Cheville nylon 8 × 40"');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-6','place','{"boxId":"ancien-5"}');
INSERT INTO "change" VALUES('001700000005000.000000','ancien-1','item','ancien-6','stock','"ok"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-7','isOut','false');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-7','kind','"tool"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-7','name','"Douille de 12, carré 1/2"');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-7','place','{"furnitureId":"ancien-3","slot":3}');
INSERT INTO "change" VALUES('001700000006000.000000','ancien-1','item','ancien-7','stock','"ok"');
INSERT INTO "change" VALUES('001700000007000.000000','ancien-1','item','ancien-7','isOut','true');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-8','isOut','false');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-8','kind','"consumable"');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-8','name','"Colle à bois"');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-8','place','{"furnitureId":"ancien-2","slot":4}');
INSERT INTO "change" VALUES('001700000008000.000000','ancien-1','item','ancien-8','stock','"ok"');
INSERT INTO "change" VALUES('001700000009000.000000','ancien-1','item','ancien-8','stock','"low"');
INSERT INTO "change" VALUES('001700000010000.000000','ancien-1','furniture','ancien-3','letter','"D"');
INSERT INTO "change" VALUES('001700000010000.000000','ancien-1','furniture','ancien-3','slots','8');
INSERT INTO "change" VALUES('001700000011000.000000','ancien-1','furniture','ancien-4','deletedAt','1700000011000');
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
INSERT INTO "furniture" VALUES(1,'ancien-2','A','Armoire','Mur de gauche','shelves',4,1.0,NULL);
INSERT INTO "furniture" VALUES(2,'ancien-3','D','Bloc à tiroirs','Mur du fond','drawers',8,2.0,NULL);
INSERT INTO "furniture" VALUES(3,'ancien-4','C','Établi','Mur du fond','shelves',2,3.0,1700000011000);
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
INSERT INTO "item" VALUES(1,'ancien-6','Cheville nylon 8 × 40','plug','[{"value":8,"unit":"mm"},{"value":40,"unit":"mm"}]','[]','supply','ok',0,NULL,NULL,'ancien-5',NULL);
INSERT INTO "item" VALUES(2,'ancien-7','Douille de 12, carré 1/2','socket','[{"value":12,"unit":"mm"}]','["1/2"]','tool','ok',1,'ancien-3',3,NULL,NULL);
INSERT INTO "item" VALUES(4,'ancien-8','Colle à bois','glue','[]','[]','consumable','low',0,'ancien-2',4,NULL,NULL);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
INSERT INTO "meta" VALUES('device_id','ancien-1');
INSERT INTO "meta" VALUES('phone_id','telephone');
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('furniture',5);
INSERT INTO "sqlite_sequence" VALUES('box',1);
INSERT INTO "sqlite_sequence" VALUES('item',5);
PRAGMA user_version = 1;
PRAGMA foreign_keys = ON;
