import { describe, expect, it } from 'vitest';

import { GARAGE } from './fixtures';
import { isShoppingNeed, needStatus, progressOf, projectNeeds, projectSteps, stepPosition } from './project';
import type { Item, Need, Project, Snapshot, Step } from './types';

const project = (id: string, doneAt: number | null = null): Project => ({ id, name: id, notes: '', doneAt });
const step = (id: string, position: number, parentId: string | null = null, isDone = false): Step => ({ id, projectId: 'p', parentId, name: id, note: '', isDone, position });
const need = (id: string, itemId: string | null, state: Need['state'] = 'missing'): Need => ({ id, projectId: 'p', name: id, itemId, quantity: '', state });
const item = (name: string): Item => GARAGE.items.find((found) => found.name === name)!;
const garage = (patch: Partial<Snapshot>): Snapshot => ({ ...GARAGE, projects: [project('p')], ...patch });

describe('étapes', () => {
  const steps = [step('c', 3), step('a', 1), step('a2', 2, 'a', true), step('a1', 1, 'a'), { ...step('ailleurs', 0), projectId: 'autre' }];
  const snapshot = garage({ steps });

  it('sont dans l’ordre, chacune avec ses sous-étapes', () =>
    expect(projectSteps(snapshot, 'p').map((s) => [s.step.id, s.children.map(({ id }) => id)])).toEqual([['a', ['a1', 'a2']], ['c', []]]));

  it('comptent toutes dans l’avancement, sauf les sous-étapes d’une étape supprimée', () => {
    expect(progressOf(snapshot, 'p')).toEqual({ done: 1, total: 4 });
    expect(progressOf(garage({ steps: steps.filter(({ id }) => id !== 'a') }), 'p')).toEqual({ done: 0, total: 1 });
  });

  it('se déplacent d’un rang parmi leurs voisines, pas au-delà', () => {
    const moved = (id: string, by: -1 | 1, list: Step[]) => {
      const position = stepPosition(garage({ steps: list }), id, by);
      return position === null ? null : projectSteps(garage({ steps: list.map((s) => (s.id === id ? { ...s, position } : s)) }), 'p').map((s) => s.step.id).join('');
    };
    const list = [step('a', 1), step('b', 2), step('c', 3)];
    expect([moved('c', -1, list), moved('a', 1, list), moved('b', 1, list), moved('b', -1, list)]).toEqual(['acb', 'bac', 'acb', 'bac']);
    expect([moved('a', -1, list), moved('c', 1, list)]).toEqual([null, null]);
    expect(stepPosition(snapshot, 'a2', -1)).toBeLessThan(1);
  });
});

describe('besoins', () => {
  const lent = { ...item('Marteau'), isOut: { to: 'Camille', since: 1 } };
  const taken = { ...item('Scie sauteuse'), isOut: { to: '', since: 1 } };
  const items = [lent, taken, item('Visseuse'), item('Colle à bois'), item('Mèche béton 12 × 160'), item('Silicone sanitaire blanc')];

  it('un outil prêté ou un consommable presque vide manque ; un outil juste sorti est sûrement déjà sur le chantier', () => {
    const needs = [...items.map(({ id, name }) => need(name, id)), need('Huile', null), need('Planches', null, 'here'), need('Supprimé', 'x')];
    const { missing, tools, supplies } = projectNeeds(garage({ items, needs }), 'p');
    const names = (list: { need: Need }[]) => list.map((n) => n.need.id);
    expect(names(missing)).toEqual(['Marteau', 'Mèche béton 12 × 160', 'Silicone sanitaire blanc', 'Huile', 'Supprimé']);
    expect(names(tools)).toEqual(['Scie sauteuse', 'Visseuse']);
    expect(names(supplies)).toEqual(['Colle à bois', 'Planches']);
  });

  it('un objet supprimé puis racheté hors inventaire ne manque plus', () => {
    expect(needStatus(garage({}), need('a', 'x', 'here'))).toMatchObject({ item: null, isMissing: false });
    expect(needStatus(garage({ items }), need('a', lent.id, 'here'))).toMatchObject({ item: lent, isMissing: true });
  });

  it('ne sont à acheter que pour un projet en cours, et s’ils ne sont pas dans l’inventaire', () => {
    const wanted = need('Huile', null, 'toBuy');
    expect(isShoppingNeed(garage({}), wanted)).toBe(true);
    expect(isShoppingNeed(garage({ projects: [project('p', 5)] }), wanted)).toBe(false);
    expect(isShoppingNeed(garage({ projects: [] }), wanted)).toBe(false);
    expect(isShoppingNeed(garage({ items }), { ...wanted, itemId: lent.id })).toBe(false);
    expect(isShoppingNeed(garage({}), need('Huile', null))).toBe(false);
  });
});
