import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { fixtureGraph, byName } from './fixture.js';

test('the fixture loads with its hierarchy', () => {
  const g = fixtureGraph();
  assert.deepEqual(
    g.roots.map((e) => e.qname),
    ['shapes'],
  );
  assert.equal(g.separator, '::');
  const names = g.childrenOf(byName(g, 'shapes')).map((e) => e.name);
  for (const n of ['Canvas', 'Circle', 'Label', 'Shape', 'demo', 'render', 'twice', '(anonymous)'])
    assert.ok(names.includes(n), n);
});

test('ancestors, descendants and containment', () => {
  const g = fixtureGraph();
  const total = byName(g, 'shapes::Canvas::total');
  assert.deepEqual(
    g.ancestorsOf(total).map((e) => e.qname),
    ['shapes::Canvas', 'shapes'],
  );
  assert.ok(g.isAncestor(byName(g, 'shapes'), total));
  assert.ok(!g.isAncestor(total, byName(g, 'shapes')));
  assert.ok(g.descendantsOf(byName(g, 'shapes::Canvas')).some((e) => e.name === 'shapes_'));
});

test('relations are indexed in both directions', () => {
  const g = fixtureGraph();
  const render = byName(g, 'shapes::render');
  assert.ok(
    g
      .outgoing(render)
      .some((r) => r.kind === 'calls' && g.entity(r.to).qname === 'shapes::Canvas::add'),
  );
  const add = byName(g, 'shapes::Canvas::add');
  assert.ok(g.incoming(add).some((r) => g.entity(r.from) === render));
});

test('kinds and categories come from the graph, not the viewer', () => {
  const g = fixtureGraph();
  assert.equal(g.kindClass(byName(g, 'shapes')), 'scope');
  assert.equal(g.kindClass(byName(g, 'shapes::Canvas')), 'type');
  assert.equal(g.kindClass(byName(g, 'shapes::render')), 'callable');
  assert.equal(g.relationCategory('owns'), 'ownership');
  assert.equal(g.relationCategory('nonsense'), 'other');
});

test('the loader rejects bad files', () => {
  const good = () =>
    structuredClone(
      JSON.parse(
        JSON.stringify({
          format: 'doxythings-graph',
          version: 1,
          language: 'x',
          scopeSeparator: '.',
          entityKinds: {},
          relationKinds: {},
          entities: [{ id: 'a', name: 'a', qname: 'a', kind: 'k' }],
          relations: [],
        }),
      ),
    );
  assert.doesNotThrow(() => GraphLoader.fromData(good()));
  assert.throws(() => GraphLoader.fromData({ ...good(), version: 2 }), /Unsupported/);
  const dup = good();
  dup.entities.push(dup.entities[0]);
  assert.throws(() => GraphLoader.fromData(dup), /Duplicate/);
  const orphan = good();
  orphan.entities[0].parent = 'nope';
  assert.throws(() => GraphLoader.fromData(orphan), /missing parent/);
  const dangling = good();
  dangling.relations.push({ kind: 'calls', from: 'a', to: 'zzz' });
  assert.throws(() => GraphLoader.fromData(dangling), /missing endpoint/);
  assert.throws(() => GraphLoader.fromGlobal({}), /no graph data/);
});

test('relation kinds read both ways', () => {
  const g = fixtureGraph();
  assert.equal(g.relationLabel('calls'), 'calls');
  assert.equal(g.relationInverse('calls'), 'called by');
  assert.equal(g.relationInverse('owns'), 'owned by');
  assert.equal(g.relationInverse('mystery'), '← mystery', 'a kind with no reverse name gets an arrow back');
});
