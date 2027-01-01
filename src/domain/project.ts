import { borrowerOf } from './loan';
import type { Item, Need, Project, Snapshot, Step } from './types';

export const findProject = (snapshot: Snapshot, id: string): Project | null => snapshot.projects.find((project) => project.id === id) ?? null;

export type StepGroup = { step: Step; children: Step[] };

/** Les étapes dans l’ordre, chacune avec ses sous-étapes. Une sous-étape dont l’étape a disparu n’y est pas. */
export function projectSteps(snapshot: Snapshot, projectId: string): StepGroup[] {
  const steps = snapshot.steps.filter((step) => step.projectId === projectId).sort((a, b) => a.position - b.position);
  return steps.filter(({ parentId }) => parentId === null).map((step) => ({ step, children: steps.filter(({ parentId }) => parentId === step.id) }));
}

/** Chaque case compte, étapes et sous-étapes. */
export function progressOf(snapshot: Snapshot, projectId: string): { done: number; total: number } {
  const steps = projectSteps(snapshot, projectId).flatMap(({ step, children }) => [step, ...children]);
  return { done: steps.filter(({ isDone }) => isDone).length, total: steps.length };
}

/** La position qui fait passer l’étape avant (-1) ou après (1) sa voisine, ou null si elle est déjà au bout. */
export function stepPosition(snapshot: Snapshot, id: string, by: -1 | 1): number | null {
  const step = snapshot.steps.find((other) => other.id === id);
  if (!step) return null;
  const groups = projectSteps(snapshot, step.projectId);
  const siblings = step.parentId === null ? groups.map((group) => group.step) : (groups.find((group) => group.step.id === step.parentId)?.children ?? []);
  const index = siblings.findIndex((other) => other.id === id);
  const next = siblings[index + by]?.position;
  if (next === undefined) return null;
  // Deux appareils ont pu donner la même position à deux étapes : on passe alors devant ou derrière les deux.
  const beyond = siblings.map(({ position }) => position).filter((position) => (position - next) * by > 0);
  return beyond.length ? (next + (by > 0 ? Math.min(...beyond) : Math.max(...beyond))) / 2 : next + by;
}

/** `item` est null si l’objet n’est pas, ou plus, dans l’inventaire. */
export type NeedStatus = { need: Need; item: Item | null; isMissing: boolean };

/** L’inventaire fait foi. Un outil seulement sorti ne manque pas : il est sans doute déjà sur le chantier. */
export function needStatus(snapshot: Snapshot, need: Need): NeedStatus {
  const item = snapshot.items.find(({ id }) => id === need.itemId) ?? null;
  if (!item) return { need, item, isMissing: need.state !== 'here' };
  return { need, item, isMissing: item.kind === 'tool' ? borrowerOf(item) !== '' : item.stock !== 'ok' };
}

export function projectNeeds(snapshot: Snapshot, projectId: string): { missing: NeedStatus[]; tools: NeedStatus[]; supplies: NeedStatus[] } {
  const needs = snapshot.needs.filter((need) => need.projectId === projectId).map((need) => needStatus(snapshot, need));
  const here = needs.filter(({ isMissing }) => !isMissing);
  return {
    missing: needs.filter(({ isMissing }) => isMissing),
    tools: here.filter(({ item }) => item?.kind === 'tool'),
    supplies: here.filter(({ item }) => item?.kind !== 'tool'),
  };
}

const isOngoing = (snapshot: Snapshot, projectId: string) => findProject(snapshot, projectId)?.doneAt === null;

/** À acheter, sans être un objet de l’inventaire : celui-là est déjà dans la liste par son stock. */
export const isShoppingNeed = (snapshot: Snapshot, need: Need): boolean =>
  need.state === 'toBuy' && isOngoing(snapshot, need.projectId) && !needStatus(snapshot, need).item;

/** Les projets en cours qui ont besoin de cet objet. */
export const projectsNeeding = (snapshot: Snapshot, itemId: string): Project[] =>
  snapshot.projects.filter(({ id, doneAt }) => doneAt === null && snapshot.needs.some((need) => need.projectId === id && need.itemId === itemId));
