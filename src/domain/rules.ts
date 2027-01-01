import { InventoryError } from './inventory';
import { cleanText } from './names';
import { findBox, findFurniture, isValidLetter, itemsInBox, MAX_SLOTS } from './places';
import { findProject } from './project';
import type { Box, Furniture, Item, Need, Place, Project, Snapshot, Step } from './types';

export type Entities = { furniture: Furniture; box: Box; item: Item; project: Project; step: Step; need: Need };
export type EntityKind = keyof Entities;

/** Du contenant au contenu : l’ordre des clés étrangères. */
export const KINDS = ['furniture', 'box', 'item', 'project', 'step', 'need'] as const satisfies readonly EntityKind[];


const slotWord = (furniture: Furniture) => (furniture.kind === 'drawers' ? 'de tiroir' : 'd’étagère');

function checkName(name: string): void {
  if (!cleanText(name)) throw new InventoryError('name-empty', 'Le nom ne peut pas être vide.');
}

function checkPlace(snapshot: Snapshot, place: Place): void {
  if ('boxId' in place) {
    if (!findBox(snapshot, place.boxId)) throw new InventoryError('not-found', 'Cette boîte n’existe plus.');
    return;
  }
  const furniture = findFurniture(snapshot, place.furnitureId);
  if (!furniture) throw new InventoryError('not-found', 'Ce meuble n’existe plus.');
  if (!Number.isInteger(place.slot) || place.slot < 1 || place.slot > furniture.slots) {
    throw new InventoryError('slot-invalid', `Le meuble ${furniture.letter} n’a pas ${slotWord(furniture)} ${place.slot}.`);
  }
}

/** Le plus grand numéro d’étagère occupé dans ce meuble, 0 s’il est vide. */
function lastUsedSlot(snapshot: Snapshot, furnitureId: string): number {
  let last = 0;
  for (const { place } of [...snapshot.boxes, ...snapshot.items]) {
    if (!('boxId' in place) && place.furnitureId === furnitureId) last = Math.max(last, place.slot);
  }
  return last;
}

function checkFurniture(snapshot: Snapshot, furniture: Furniture): void {
  checkName(furniture.name);
  const { letter, slots } = furniture;
  if (!isValidLetter(letter)) {
    throw new InventoryError('letter-invalid', 'Choisis une lettre de A à Z, sauf M (confusion avec les filetages M6, M8…).');
  }
  // Une fusion peut donner deux meubles de même lettre : chacun peut garder la sienne, pas en prendre une déjà prise.
  if (findFurniture(snapshot, furniture.id)?.letter !== letter && snapshot.furniture.some((other) => other.letter === letter)) {
    throw new InventoryError('letter-taken', `La lettre ${letter} est déjà prise par un autre meuble.`);
  }
  if (!Number.isInteger(slots) || slots < 1 || slots > MAX_SLOTS) {
    throw new InventoryError('slot-invalid', `Un meuble a entre 1 et ${MAX_SLOTS} étagères ou tiroirs.`);
  }
  const used = lastUsedSlot(snapshot, furniture.id);
  if (used > slots) throw new InventoryError('not-empty', `Vide d’abord ${letter}${used} : cet emplacement n’est pas vide.`);
}

function checkBoxNumber(snapshot: Snapshot, { id, number }: Box): void {
  if (findBox(snapshot, id)?.number !== number && snapshot.boxes.some((other) => other.number === number)) {
    throw new InventoryError('number-taken', `Le numéro ${number} est déjà pris par une autre boîte.`);
  }
}

function checkStep(snapshot: Snapshot, { projectId, parentId }: Step): void {
  if (parentId === null) return;
  const parent = snapshot.steps.find(({ id }) => id === parentId);
  if (!parent || parent.projectId !== projectId || parent.parentId !== null) throw new InventoryError('not-found', 'Cette étape n’existe plus.');
}

/** Lève une `InventoryError` si l’entité ne peut pas exister ainsi dans cet inventaire. */
export function checkEntity<K extends EntityKind>(snapshot: Snapshot, kind: K, entity: Entities[K]): void {
  if (kind === 'furniture') return checkFurniture(snapshot, entity as Furniture);
  checkName(entity.name);
  if (kind === 'project') return;
  if (kind === 'step' || kind === 'need') {
    if (!findProject(snapshot, (entity as Step | Need).projectId)) throw new InventoryError('not-found', 'Ce projet n’existe plus.');
    return kind === 'step' ? checkStep(snapshot, entity as Step) : undefined;
  }
  checkPlace(snapshot, (entity as Box | Item).place);
  if (kind === 'box') checkBoxNumber(snapshot, entity as Box);
}

/** Lève une `InventoryError` si l’entité contient encore quelque chose. */
export function checkRemovable(snapshot: Snapshot, kind: EntityKind, id: string): void {
  if (kind === 'furniture' && lastUsedSlot(snapshot, id) > 0) {
    throw new InventoryError('not-empty', 'Ce meuble n’est pas vide : range d’abord son contenu ailleurs.');
  }
  if (kind === 'box' && itemsInBox(snapshot, id).length > 0) {
    throw new InventoryError('not-empty', 'Cette boîte n’est pas vide : range d’abord son contenu ailleurs.');
  }
}
