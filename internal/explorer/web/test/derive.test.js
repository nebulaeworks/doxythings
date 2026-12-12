import test from 'node:test';
import assert from 'node:assert/strict';
import { Matcher } from '../src/recipe/Matcher.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';
import { CollapseRule } from '../src/recipe/CollapseRule.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { FocusRule } from '../src/recipe/FocusRule.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { fixtureGraph, byName } from './fixture.js';

const g = fixtureGraph();
const deriver = new ViewDeriver();
const m = (qname) => new Matcher({ qname });
const shown = (view) => [...view.nodes.values()].map((n) => n.entity.qname).sort();
const edge = (view, kind, from, to) =>
  view.edges.find(
    (e) => e.kind === kind && e.from.entity.qname === from && e.to.entity.qname === to,
  );

test('the default view shows only the named namespaces', () => {
  const v = deriver.derive(g, Recipe.empty());
  assert.deepEqual(shown(v), ['shapes'], 'the anonymous namespace is implementation detail');
  assert.ok(v.node(byName(g, 'shapes').id).hidden > 10, 'the contents are counted, not shown');
});

test('internal scopes appear when their container is expanded', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  assert.ok(shown(v).includes('shapes::(anonymous)'));
});

test('expand shows contents, collapse takes them away again, later wins', () => {
  const expand = Recipe.empty().withRule(new ExpandRule(m('shapes'), 1));
  assert.ok(shown(deriver.derive(g, expand)).includes('shapes::Canvas'));
  assert.ok(
    !shown(deriver.derive(g, expand)).includes('shapes::Canvas::total'),
    'depth 1 stops at the class',
  );
  assert.ok(
    shown(deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 2)))).includes(
      'shapes::Canvas::total',
    ),
  );
  const back = expand.withRule(new CollapseRule(m('shapes')));
  assert.deepEqual(
    shown(deriver.derive(g, back)),
    ['shapes'],
    'a collapsed box shows nothing inside',
  );
});

test('relations lift onto the visible boxes and share one line per pair and kind', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  assert.equal(edge(v, 'inherits', 'shapes::Circle', 'shapes::Shape').weight, 1);
  const owns = edge(v, 'owns', 'shapes::Canvas', 'shapes::Shape');
  assert.ok(owns, 'the field lifts to its class');
  assert.equal(owns.relations.find((r) => r.kind === 'owns').detail.mode, 'unique', 'and the edge remembers why');
  const between = (a, b) =>
    v.edges.filter((e) => e.from.entity.qname === a && e.to.entity.qname === b);
  const render = between('shapes::render', 'shapes::Canvas');
  const kinds = new Set(render.flatMap((e) => e.relations.map((r) => r.kind)));
  assert.equal(render.length, kinds.size, 'each kind between two boxes gets one line');
  for (const e of render) {
    assert.ok(e.relations.every((r) => r.kind === e.kind), 'which carries only its kind');
    assert.equal(e.weight, e.relations.reduce((sum, r) => sum + r.weight, 0), 'and weighs their total');
  }
  const ids = v.edges.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, 'and every line has its own id');
});

test('lines between boxes follow the boxes that are open', () => {
  const closed = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  const open = deriver.derive(
    g,
    Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)).withRule(new ExpandRule(m('shapes::Canvas'), 1)),
  );
  const into = (v) => v.edges.filter((e) => e.to.entity.qname.startsWith('shapes::Canvas')).length;
  assert.ok(into(open) >= into(closed), 'opening a box can only split its lines');
  assert.ok(
    open.edges.some((e) => e.from.entity.qname.startsWith('shapes::Canvas::')),
    'lines now start at the members',
  );
});

test('two kinds between the same boxes draw two lines', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  const pairs = new Map();
  for (const e of v.edges) {
    const key = `${e.from.id}>${e.to.id}`;
    pairs.set(key, [...(pairs.get(key) ?? []), e.kind]);
  }
  assert.ok([...pairs.values()].some((kinds) => kinds.length > 1), 'the fixture has such a pair');
  for (const kinds of pairs.values()) assert.equal(new Set(kinds).size, kinds.length);
});

test('an edge between a box and one inside it is not drawn', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  for (const e of v.edges) assert.ok(!e.from.contains(e.to) && !e.to.contains(e.from));
});

test('settings filter by relation kind, weight and certainty', () => {
  const expand = new ExpandRule(m('shapes'), 2);
  const only = (patch) => deriver.derive(g, Recipe.empty().withRule(expand).withSettings(patch));
  assert.ok(only({ relations: ['owns'] }).edges.every((e) => e.kind === 'owns'));
  assert.ok(only({ relations: ['reads', 'writes'] }).edges.some((e) => e.kind === 'writes'));
  assert.ok(only({ minWeight: 2 }).edges.every((e) => e.weight >= 2));
  const noGuesses = only({ relations: ['calls'], certainty: ['exact'] });
  assert.ok(
    !edge(noGuesses, 'calls', 'shapes::Canvas::total', 'shapes::Circle::area'),
    'possible overrides can be hidden',
  );
  assert.ok(
    edge(only({ relations: ['calls'] }), 'calls', 'shapes::Canvas::total', 'shapes::Circle::area')
      .certainty === 'possible',
  );
});

test('exclude removes entities and their contents and always wins', () => {
  const expand = new ExpandRule(m('shapes'), 2);
  const v = deriver.derive(
    g,
    Recipe.empty()
      .withRule(new ExcludeRule(m('shapes::Canvas')))
      .withRule(expand),
  );
  assert.ok(
    !shown(v).some((q) => q.startsWith('shapes::Canvas')),
    'excluded even though expanded after',
  );
  assert.ok(
    v.edges.every(
      (e) =>
        !e.from.entity.qname.startsWith('shapes::Canvas') &&
        !e.to.entity.qname.startsWith('shapes::Canvas'),
    ),
  );
});

test('focus keeps only the neighbourhood and the boxes around it', () => {
  const focus = new FocusRule(m('shapes::Canvas::shapes_'), ['owns'], 'out', 1);
  const v = deriver.derive(g, Recipe.empty().withRule(focus));
  assert.deepEqual(shown(v), [
    'shapes',
    'shapes::Canvas',
    'shapes::Canvas::shapes_',
    'shapes::Shape',
  ]);
  assert.equal(v.edges.length, 1);
  assert.equal(v.edges[0].kind, 'owns');
  assert.ok(v.focused);
  const wider = deriver.derive(
    g,
    Recipe.empty().withRule(new FocusRule(m('shapes::Shape'), ['inherits'], 'in', 1)),
  );
  assert.ok(shown(wider).includes('shapes::Circle'), 'who inherits Shape');
  const both = deriver.derive(
    g,
    Recipe.empty()
      .withRule(focus)
      .withRule(new FocusRule(m('shapes::Shape'), ['inherits'], 'in', 1)),
  );
  assert.ok(
    shown(both).includes('shapes::Circle') && shown(both).includes('shapes::Canvas::shapes_'),
    'focus rules combine as a union',
  );
});

test('focus follows the recipe relations by default and hops outwards', () => {
  const one = deriver.derive(
    g,
    Recipe.empty().withRule(new FocusRule(m('shapes::render'), null, 'out', 1)),
  );
  assert.ok(shown(one).includes('shapes::makeCircle'));
  assert.ok(!shown(one).includes('shapes::(anonymous)::bump'), 'bump is two calls away');
  const two = deriver.derive(
    g,
    Recipe.empty().withRule(new FocusRule(m('shapes::render'), ['calls'], 'out', 2)),
  );
  assert.ok(shown(two).includes('shapes::(anonymous)::bump'));
});

test('rules that match nothing are reported as stale', () => {
  const dead = new ExcludeRule(m('no::such::thing'));
  const live = new ExcludeRule(m('shapes::Canvas'));
  const v = deriver.derive(g, Recipe.empty().withRule(dead).withRule(live));
  assert.deepEqual(v.stale, [dead]);
});

test('deriving twice gives the same view', () => {
  const r = Recipe.empty()
    .withRule(new ExpandRule(m('shapes'), 2))
    .withRule(new ExcludeRule(m('**::(anonymous)')));
  const ids = (v) => [shown(v), v.edges.map((e) => e.id).sort()];
  assert.deepEqual(ids(deriver.derive(g, r)), ids(deriver.derive(g, r)));
});

test('focusing a container follows the relations of everything inside it', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new FocusRule(m('shapes::Canvas'), null, 'both', 1)));
  assert.ok(shown(v).includes('shapes::Canvas::shapes_'), 'its members are kept');
  assert.ok(shown(v).includes('shapes::Shape'), 'and what they own');
  assert.ok(v.edges.length > 0, 'so the focused view has edges');
});

test('generated entities are hidden unless the recipe shows them', () => {
  const open = new ExpandRule(m('shapes'), 1);
  const hidden = deriver.derive(g, Recipe.empty().withRule(open));
  assert.ok(!shown(hidden).includes('shapes::generatedOne'));
  const visible = deriver.derive(
    g,
    Recipe.empty().withRule(open).withSettings({ showGenerated: true }),
  );
  assert.ok(shown(visible).includes('shapes::generatedOne'));
});

test('a view finds its edges by id', () => {
  const v = deriver.derive(g, Recipe.empty().withRule(new ExpandRule(m('shapes'), 1)));
  const first = v.edges[0];
  assert.equal(v.edge(first.id), first);
  assert.equal(v.edge('nothing'), null);
});
