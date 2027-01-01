import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { shoppingList } from '../domain/places';
import { createMemoryPhotos } from './memoryPhotos';
import { openNodeDb } from './nodeDb';
import { openInventory } from './sqliteInventory';

type Phone = Awaited<ReturnType<typeof openInventory>>;
let time: number;
let folder: string;
beforeEach(() => {
  time = 1_000;
  folder = mkdtempSync(join(tmpdir(), 'garage-map-'));
});
afterEach(() => rmSync(folder, { recursive: true }));

function open(name: string, db = openNodeDb()): Promise<Phone> {
  let ids = 0;
  return openInventory(db, { newId: () => `${name}${time}-${ids++}`, now: () => time++, photos: createMemoryPhotos(), openLocalDb: async () => openNodeDb() });
}

async function sync(a: Phone, b: Phone) {
  await b.merge(await a.getChangesSince(await b.getVersion()));
  await a.merge(await b.getChangesSince(await a.getVersion()));
  expect(a.getSnapshot()).toEqual(b.getSnapshot());
}

const names = (phone: Phone) => {
  const { projects, steps, needs } = phone.getSnapshot();
  return [projects, steps, needs].map((list) => list.map(({ name }) => name));
};

async function fill(phone: Phone) {
  const { id: projectId } = await phone.addProject(' étagère du salon');
  const { id: stepId } = await phone.addStep(projectId, 'couper');
  const { id: childId } = await phone.addStep(projectId, 'tracer', stepId);
  const { id: needId } = await phone.addNeed(projectId, { name: 'huile de lin', itemId: null, quantity: ' 1 L ' });
  return { projectId, stepId, childId, needId };
}

describe('projets', () => {
  it('se remplissent, et survivent à la fermeture', async () => {
    const file = join(folder, 'garage.db');
    const db = openNodeDb(file);
    const phone = await open('a', db);
    const { projectId, stepId, childId, needId } = await fill(phone);
    await phone.updateProject(projectId, { notes: ' 1,20 m du sol\r\n\r\n3 cm à droite\u0000 ' });
    await phone.updateStep(childId, { note: 'à 80 cm' });
    await phone.setStepDone(childId, true);
    await phone.setNeedState(needId, 'toBuy');
    await phone.setProjectDone(projectId, true);
    const expected = {
      projects: [{ id: projectId, name: 'Étagère du salon', notes: '1,20 m du sol\n\n3 cm à droite', doneAt: expect.any(Number) }],
      steps: [
        { id: stepId, projectId, parentId: null, name: 'Couper', note: '', isDone: false, position: 1 },
        { id: childId, projectId, parentId: stepId, name: 'Tracer', note: 'à 80 cm', isDone: true, position: 2 },
      ],
      needs: [{ id: needId, projectId, name: 'Huile de lin', itemId: null, quantity: '1 L', state: 'toBuy' }],
    };
    expect(phone.getSnapshot()).toMatchObject(expected);
    db.close();
    expect((await open('a', openNodeDb(file))).getSnapshot()).toMatchObject(expected);
  });

  it('chaque écriture s’annule', async () => {
    const phone = await open('a');
    const { projectId, stepId, needId } = await fill(phone);
    await phone.addStep(projectId, 'poncer');
    const before = phone.getSnapshot();
    const writes = [
      () => phone.updateProject(projectId, { name: 'autre', notes: 'x' }),
      () => phone.setProjectDone(projectId, true),
      () => phone.removeProject(projectId),
      () => phone.updateStep(stepId, { name: 'scier', note: 'x' }),
      () => phone.setStepDone(stepId, true),
      () => phone.moveStep(stepId, 1),
      () => phone.removeStep(stepId),
      () => phone.updateNeed(needId, { name: 'vernis', quantity: '2' }),
      () => phone.setNeedState(needId, 'here'),
      () => phone.removeNeed(needId),
      async () => (await phone.addProject('b')).undo,
    ];
    for (const write of writes) {
      const undo = await write();
      expect(phone.getSnapshot()).not.toEqual(before);
      await undo();
      expect(phone.getSnapshot()).toEqual(before);
    }
  });

  it('supprimer un projet ou une étape cache ce qu’il contient, et l’annuler le remet', async () => {
    const phone = await open('a');
    const { projectId, stepId } = await fill(phone);
    const undoStep = await phone.removeStep(stepId);
    expect(names(phone)).toEqual([['Étagère du salon'], [], ['Huile de lin']]);
    await undoStep();
    const undo = await phone.removeProject(projectId);
    expect(names(phone)).toEqual([[], [], []]);
    await undo();
    expect(names(phone)).toEqual([['Étagère du salon'], ['Couper', 'Tracer'], ['Huile de lin']]);
  });

  it('refuse un nom vide, un projet disparu et une sous-étape de sous-étape', async () => {
    const phone = await open('a');
    const { projectId, stepId, childId } = await fill(phone);
    await expect(phone.addProject('  ')).rejects.toMatchObject({ code: 'name-empty' });
    await expect(phone.addStep('x', 'a')).rejects.toMatchObject({ code: 'not-found' });
    await expect(phone.addStep(projectId, 'a', 'x')).rejects.toMatchObject({ code: 'not-found' });
    await expect(phone.addStep(projectId, 'a', childId)).rejects.toMatchObject({ code: 'not-found' });
    const { id: other } = await phone.addProject('autre');
    await expect(phone.addStep(other, 'a', stepId)).rejects.toMatchObject({ code: 'not-found' });
    await expect(phone.addNeed('x', { name: 'a', itemId: null, quantity: '' })).rejects.toMatchObject({ code: 'not-found' });
  });

  it('un besoin survit à la suppression de son objet, et peut encore changer', async () => {
    const phone = await open('a');
    const { id: furnitureId } = await phone.addFurniture({ letter: 'A', name: 'a', zone: 'mur', kind: 'shelves', slots: 2 });
    const { id: itemId } = await phone.addItem('Perceuse', 'tool', { furnitureId, slot: 1 });
    const { projectId } = await fill(phone);
    const { id } = await phone.addNeed(projectId, { name: 'Perceuse', itemId, quantity: '' });
    await phone.removeItem(itemId);
    await phone.setNeedState(id, 'toBuy');
    expect(shoppingList(phone.getSnapshot()).needs.map(({ name }) => name)).toEqual(['Perceuse']);
  });
});

describe('fusion des projets', () => {
  it('garde ce que chacun a fait de son côté', async () => {
    const [a, b] = [await open('a'), await open('b')];
    const { projectId, stepId, childId } = await fill(a);
    await sync(a, b);
    await a.setStepDone(stepId, true);
    await b.setStepDone(childId, true);
    await b.updateProject(projectId, { notes: 'deux\nlignes' });
    await a.addStep(projectId, 'poncer');
    await b.addStep(projectId, 'huiler');
    await sync(a, b);
    expect(a.getSnapshot().steps.filter(({ isDone }) => isDone)).toHaveLength(2);
    expect(a.getSnapshot().steps).toHaveLength(4);
    expect(a.getSnapshot().projects[0].notes).toBe('deux\nlignes');
  });

  it('un projet supprimé d’un côté et complété de l’autre reste supprimé ; l’annuler remet tout', async () => {
    const [a, b] = [await open('a'), await open('b')];
    const { projectId } = await fill(a);
    await sync(a, b);
    const undo = await a.removeProject(projectId);
    await b.addStep(projectId, 'poncer');
    await sync(a, b);
    expect(names(b)).toEqual([[], [], []]);
    await undo();
    await sync(a, b);
    expect(names(b)[1]).toEqual(['Couper', 'Tracer', 'Poncer']);
  });

  it('une valeur incorrecte est refusée', async () => {
    const [a, b] = [await open('a'), await open('b')];
    await fill(a);
    const lines = await a.getChangesSince({});
    const bad = { notes: '"a\\u0000"', doneAt: '"hier"', projectId: '""', parentId: '3', isDone: '1', position: 'null', itemId: '""', quantity: '3', state: '"autre"', note: '"a\\nb"' };
    for (const [field, value] of Object.entries(bad)) {
      await expect(b.merge(lines.map((line) => (line.field === field ? { ...line, value } : line))), field).rejects.toMatchObject({ code: 'sync-invalid' });
    }
    await b.merge(lines);
    expect(names(b)).toEqual(names(a));
  });
});

describe('sauvegarde des projets', () => {
  it('se réimporte à l’identique', async () => {
    const [a, b] = [await open('a'), await open('b')];
    const { projectId, childId } = await fill(a);
    await a.updateProject(projectId, { notes: 'deux\nlignes' });
    await a.setStepDone(childId, true);
    await a.setProjectDone(projectId, true);
    await b.importJson(await a.exportJson());
    expect(b.getSnapshot()).toEqual(a.getSnapshot());
  });

  it('ne ramène pas ce qui a été ajouté depuis, même caché par la suppression du projet', async () => {
    const phone = await open('a');
    const { projectId } = await fill(phone);
    const json = await phone.exportJson();
    await phone.addStep(projectId, 'poncer');
    await phone.addNeed(projectId, { name: 'vernis', itemId: null, quantity: '' });
    await phone.removeProject(projectId);
    await phone.importJson(json);
    expect(names(phone)).toEqual([['Étagère du salon'], ['Couper', 'Tracer'], ['Huile de lin']]);
  });

  it('une sauvegarde d’avant les projets se lit encore', async () => {
    const phone = await open('a');
    await fill(phone);
    const { projects, steps, needs, ...old } = JSON.parse(await phone.exportJson());
    expect([projects, steps, needs].map((list) => list.length)).toEqual([1, 2, 1]);
    await phone.importJson(JSON.stringify({ ...old, version: 3 }));
    expect(names(phone)).toEqual([[], [], []]);
  });

  it.each([
    ['une étape sans projet', { projects: [] }],
    ['un identifiant en double', { projects: [0, 1].map(() => ({ id: 'p', name: 'a', notes: '', doneAt: null })), steps: [], needs: [] }],
    ['une date incorrecte', { projects: [{ id: 'p', name: 'a', notes: '', doneAt: 'hier' }], steps: [], needs: [] }],
    ['une liste absente', { steps: undefined }],
  ])('refuse %s', async (_, patch) => {
    const phone = await open('a');
    await fill(phone);
    const before = phone.getSnapshot();
    const file = JSON.parse(await phone.exportJson());
    await expect(phone.importJson(JSON.stringify({ ...file, ...patch }))).rejects.toMatchObject({ code: 'backup-invalid' });
    expect(phone.getSnapshot()).toEqual(before);
  });
});
