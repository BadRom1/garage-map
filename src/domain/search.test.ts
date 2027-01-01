import { describe, expect, it } from 'vitest';

import { GARAGE, makeItem } from './fixtures';
import { search, type SearchHit } from './search';
import type { Snapshot } from './types';

const label = (hit: SearchHit) => (hit.type === 'item' ? hit.item.name : hit.type === 'box' ? `Boîte ${hit.box.number}` : hit.code);
const found = (query: string, snapshot = GARAGE) => search(snapshot, query).groups.flatMap(({ hits }) => hits.map(label));

describe('search', () => {
  it('« 12 » trouve 8 objets groupés par catégorie et dimension', () => {
    const { groups, itemCount, boxCount } = search(GARAGE, '12');
    expect([itemCount, boxCount]).toEqual([8, 0]);
    expect(groups.map(({ title, hits }) => [title, hits.length])).toEqual([
      ['Clés, 12 mm', 2],
      ['Douilles, 12 mm', 1],
      ['Rallonges de cliquet, 12 cm', 1],
      ['Mèches et forets, 12 mm', 2],
      ['Chevilles, 12 mm', 1],
      ['Boulons et écrous, M12', 1],
    ]);
  });

  it.each([
    ['12 cm', ['Rallonge de 12 cm']],
    ['120 mm', ['Rallonge de 12 cm']],
    ['0,6 m', ['Niveau de 60 cm']],
    ['12x160', ['Mèche béton 12 × 160']],
    ['12 × 160', ['Mèche béton 12 × 160']],
    ['3,5', ['Vis placo 3,5 × 35']],
    ['3.5', ['Vis placo 3,5 × 35']],
    ['m12', ['Boulon M12 × 80']],
    ['M12', ['Boulon M12 × 80']],
    ['120', ['Papier abrasif grain 120']],
    ['1/2', ['Douille de 12, carré 1/2', 'Douille de 17, carré 1/2']],
    ['½ 17', ['Douille de 17, carré 1/2']],
    ['foret béton', ['Mèche béton 12 × 160', 'Mèche béton 8 × 160']],
    ['méche', ['Mèche béton 12 × 160', 'Mèche bois 12', 'Mèche béton 8 × 160', 'Mèche métal 6']],
    ['perseuse', ['Perceuse à percussion']],
    ['silicone', ['Silicone sanitaire blanc']],
    ['mastic', ['Silicone sanitaire blanc']],
    ['wago', ['Dominos']],
    ['boîte 4', ['Boîte 4']],
    ['tournevis', []],
    ['   ', []],
    ['de', []],
  ])('« %s »', (query, expected) => expect(found(query)).toEqual(expected));

  const withItems = (...names: string[]): Snapshot => ({
    ...GARAGE,
    items: names.map((name, i) => makeItem(`n${i}`, name, { furnitureId: 'f-A', slot: 1 })),
  });

  it('retrouve une clé double par chaque taille et par les deux', () => {
    const garage = withItems('Clé plate 12/13', 'Douille carré 1/2', 'Clé plate 10/11');
    for (const query of ['12', '13', '12/13', 'clé 13', '13 mm']) expect(found(query, garage), query).toEqual(['Clé plate 12/13']);
    expect(found('1/2', garage)).toEqual(['Douille carré 1/2']);
  });

  it('retrouve un nom avec des zéros', () => {
    const garage = withItems('Tournevis PH0', 'Tournevis PH2', 'Laine d’acier 000');
    expect(found('ph0', garage)).toEqual(['Tournevis PH0']);
    expect(found('000', garage)).toEqual(['Laine d’acier 000']);
    expect(found('laine d’acier 000', garage)).toEqual(['Laine d’acier 000']);
  });

  it('« outils », « fournitures » et « consommables » ramènent les objets de ce type', () => {
    const [saw, screw, glue, unknown] = withItems('Scie', 'Vis 4 × 40', 'Colle à bois', 'Truc').items;
    const garage = { ...GARAGE, items: [saw, screw, glue, { ...unknown, kind: 'tool' as const }] };
    for (const query of ['outils', 'outil', 'Outils']) expect(found(query, garage), query).toEqual(['Scie', 'Truc']);
    for (const query of ['fournitures', 'fourniture', 'fournitures 40']) expect(found(query, garage), query).toEqual(['Vis 4 × 40']);
    for (const query of ['consommables', 'consommable']) expect(found(query, garage), query).toEqual(['Colle à bois']);
    expect(found('outils', { ...garage, items: [{ ...saw, kind: 'supply' }] })).toEqual([]);
  });

  it('retrouve par l’emprunteur, après tout le reste et sans rien y changer', () => {
    const garage: Snapshot = { ...GARAGE, items: GARAGE.items.map((item) => (item.name === 'Marteau' ? { ...item, isOut: { to: 'Jean-Marc Colle', since: 1 } } : item)) };
    const { groups, itemCount, boxCount } = search(garage, 'colle');
    expect(groups.slice(0, -1)).toEqual(search(GARAGE, 'colle').groups);
    expect(groups.at(-1)).toMatchObject({ title: 'Prêtés', hits: [{ item: { name: 'Marteau' }, code: 'F4' }] });
    expect([itemCount, boxCount]).toEqual([search(GARAGE, 'colle').itemCount + 1, 0]);
    for (const query of ['jean marc', 'Marc', 'jean-marc colle']) expect(found(query, garage), query).toEqual(['Marteau']);
    // Déjà trouvé par son nom : une seule fois.
    expect(found('marteau', garage)).toEqual(['Marteau']);
    expect(found('marteaux', garage)).toEqual(['Marteau']);
    expect(found('12', garage)).toEqual(found('12'));
    for (const query of ['jean 12', 'jean paul']) expect(found(query, garage), query).toEqual([]);
  });

  it('donne le code et la boîte de chaque objet', () => {
    const [hit] = search(GARAGE, 'molly').groups[0].hits;
    expect(hit).toMatchObject({ type: 'item', code: 'B1', box: { number: 4 } });
  });

  it('compte le contenu d’une boîte', () => {
    expect(search(GARAGE, 'boîte 4').groups).toMatchObject([{ title: 'Boîtes', hits: [{ type: 'box', code: 'B1', itemCount: 3 }] }]);
  });

  it('un code montre l’étagère et son contenu', () => {
    const result = search(GARAGE, ' b5 ');
    expect(result.groups.map(({ title, hits }) => [title, hits.length])).toEqual([['Emplacement B5', 1], ['Rangé ici', 3]]);
    expect(result.itemCount).toBe(3);
    expect(result.groups[0].hits[0]).toMatchObject({ type: 'shelf', code: 'B5', furniture: { letter: 'B' }, place: { furnitureId: 'f-B', slot: 5 } });
  });

  it('un code compte aussi ce qui est dans les boîtes', () => {
    const { groups, itemCount, boxCount } = search(GARAGE, 'B1');
    expect([itemCount, boxCount]).toEqual([3, 1]);
    expect(groups.map(({ title }) => title)).toEqual(['Emplacement B1', 'Rangé ici', 'Boîtes']);
  });

  it('un code partagé par deux meubles montre les deux étagères et leurs contenus', () => {
    const [first] = GARAGE.furniture;
    const twin = { ...first, id: 'f-A2', name: 'Autre armoire', slots: 7 };
    const garage = { ...GARAGE, furniture: [...GARAGE.furniture, twin], items: [...GARAGE.items, makeItem('x', 'Rabot', { furnitureId: 'f-A2', slot: 2 })] };
    const { groups, itemCount } = search(garage, 'A2');
    expect(groups[0]).toMatchObject({ title: 'Emplacement A2', hits: [{ furniture: first }, { furniture: twin, place: { furnitureId: 'f-A2', slot: 2 } }] });
    expect(groups[1].hits.map(label)).toEqual(['Colle à bois', 'Silicone sanitaire blanc', 'Colle époxy', 'Rabot']);
    expect(itemCount).toBe(4);
    expect(search(garage, 'A7').groups[0].hits).toMatchObject([{ furniture: twin }]);
  });

  it('accepte un code à deux chiffres, seulement si l’étagère existe', () => {
    expect(found('L12')).toEqual(['L12']);
    expect(search(GARAGE, 'L13').groups[0]?.title).not.toBe('Emplacement L13');
    expect(search(GARAGE, 'Z1').itemCount).toBe(0);
  });

  it('reste nettement sous 100 ms sur 3000 objets', () => {
    const names = GARAGE.items.map(({ name }) => name);
    const items = Array.from({ length: 3000 }, (_, i) => makeItem(`x${i}`, `${names[i % names.length]} lot ${i}`, { furnitureId: 'f-A', slot: 1 }));
    const big: Snapshot = { ...GARAGE, items };
    for (const query of ['foret béton 12', '12', 'perseuse', 'A1']) {
      // La meilleure de trois : une machine occupée ralentit une mesure, pas toutes.
      const times = Array.from({ length: 3 }, () => {
        const start = performance.now();
        search(big, query);
        return performance.now() - start;
      });
      expect(Math.min(...times), query).toBeLessThan(60);
    }
  });
});
