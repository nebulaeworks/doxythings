import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { CollapseRule } from '../src/recipe/CollapseRule.js';
import { FocusRule } from '../src/recipe/FocusRule.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Openness } from '../src/derive/Openness.js';
import { Store } from '../src/state/Store.js';
import { CommandBus } from '../src/state/CommandBus.js';
import { AddRuleCommand } from '../src/state/AddRuleCommand.js';
import { RevealCommand } from '../src/state/RevealCommand.js';
import { Canvas } from '../src/ui/Canvas.js';

const g = fixtureGraph();
const m = (qname) => new Matcher({ qname });
const focus = new FocusRule(m('shapes::Canvas::total'), null, 'both', 1);
const derive = (...rules) => new ViewDeriver().derive(g, new Recipe(rules));
const names = (view) => [...view.nodes.values()].map((n) => n.entity.qname);
const canvasMembers = g.entities.filter((e) => e.parent === 'c:shapes::Canvas' && !e.tags.includes('generated'));

test('a focus opens the boxes that lead to what is in focus, and no more', () => {
  const v = derive(focus);
  assert.ok(names(v).includes('shapes::Canvas::total'));
  const canvas = v.node('c:shapes::Canvas');
  assert.ok(canvas.children.length < canvasMembers.length, 'Canvas shows only the members in focus');
  assert.ok(canvas.closedInside, 'and knows it has more inside');
  assert.equal(Openness.of(canvas), 'scopes');
});

test('collapsing inside a focus closes the box and lifts its lines onto it', () => {
  const v = derive(focus, new CollapseRule(m('shapes::Canvas')));
  assert.equal(v.node('c:shapes::Canvas').children.length, 0);
  assert.ok(v.edges.some((e) => e.from.entity.qname === 'shapes::Canvas' || e.to.entity.qname === 'shapes::Canvas'));
});

test('expanding inside a focus shows everything in the box; rules from before the focus do not count', () => {
  const after = derive(focus, new ExpandRule(m('shapes::Canvas'), 1));
  assert.equal(after.node('c:shapes::Canvas').children.length, canvasMembers.length);
  const before = derive(new CollapseRule(m('shapes::Canvas')), focus);
  assert.ok(before.node('c:shapes::Canvas').children.length > 0, 'a collapse made before the focus is about the old view');
});

test('members opened inside a focus show their lines to what is already drawn', () => {
  const base = derive(focus);
  const before = new Set(base.nodes.keys());
  const opened = derive(focus, new ExpandRule(m('shapes::Canvas'), 1));
  const fresh = opened.edges.filter((e) => !before.has(e.from.id) || !before.has(e.to.id));
  assert.ok(fresh.length > 0, 'a newly shown member has lines');
  for (const e of opened.edges) assert.ok(opened.node(e.from.id) && opened.node(e.to.id), 'between drawn boxes only');
  assert.equal(opened.nodes.size, base.nodes.size + canvasMembers.length - base.node('c:shapes::Canvas').children.length, 'and no new boxes beyond the members');
});

test('revealing inside a focus reopens the box and keeps the focus', () => {
  const store = new Store(g, new Recipe([focus, new CollapseRule(m('shapes::Canvas'))]));
  const bus = new CommandBus(store);
  const total = g.entities.find((e) => e.qname === 'shapes::Canvas::total');
  bus.execute(new RevealCommand(total.id, new ViewDeriver().derive(g, store.recipe)));
  const view = new ViewDeriver().derive(g, store.recipe);
  assert.ok(view.node(total.id), 'the entity is shown');
  assert.ok(view.focused, 'and the focus stays');
  assert.deepEqual(store.recipe.rules.map((r) => r.op), ['focus']);
});

test('a box with only hidden contents says why', () => {
  assert.match(Canvas.whyEmpty('ir', ['generated', 'generated']), /ir is hidden.*Generated entities” in the filters/);
  assert.match(Canvas.whyEmpty('C', ['access', 'excluded']), /Members shown here.*; or excluded/);
});

test('a focus that follows named kinds, or every kind, draws the lines it followed', async () => {
  const { fixtureGraph, byName } = await import('./fixture.js');
  const { ViewDeriver } = await import('../src/derive/ViewDeriver.js');
  const { Recipe } = await import('../src/recipe/Recipe.js');
  const { FocusRule } = await import('../src/recipe/FocusRule.js');
  const { Matcher } = await import('../src/recipe/Matcher.js');
  const g = fixtureGraph();
  const m = new Matcher({ qname: 'shapes::Shape' });
  const derive = (rule) => new ViewDeriver().derive(g, Recipe.empty().withRule(rule));
  const kinds = (v) => new Set(v.edges.map((e) => e.kind));
  const enabled = derive(new FocusRule(m, null, 'in', FocusRule.ALL));
  assert.ok(!kinds(enabled).has('uses-type'), 'the enabled kinds alone leave uses-type out');
  const typed = derive(new FocusRule(m, ['uses-type'], 'in', 1));
  assert.ok(kinds(typed).has('uses-type'), 'following uses-type draws it, though the filter has it off');
  const every = derive(new FocusRule(m, FocusRule.EVERY, 'in', FocusRule.ALL));
  assert.ok(every.nodes.size > enabled.nodes.size, 'every kind reaches more of what depends on Shape');
  assert.ok(kinds(every).has('uses-type') && kinds(every).has('transfers'));
  assert.match(new FocusRule(m, FocusRule.EVERY, 'in', FocusRule.ALL).describe(), /every relation in, all the way/);
  const uses = g.incoming(byName(g, 'shapes::Shape')).find((r) => r.kind === 'uses-type');
  assert.equal(enabled.counts(uses), false, 'the view says the filters hide a uses-type relation');
  assert.equal(every.counts(uses), true, 'unless a focus followed it');
});

import { FocusCommand } from '../src/state/FocusCommand.js';
import { FocusDefaults } from '../src/state/FocusDefaults.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';

const byQname = (q) => g.entities.find((e) => e.qname === q);

test('a focus records which entities are in focus and how far away the rest are', () => {
  const v = derive(new FocusRule(m('shapes::Canvas::total'), null, 'both', 2));
  const total = byQname('shapes::Canvas::total');
  assert.ok(v.reach.isFocal(total.id));
  assert.equal(v.reach.depthOf(total.id), 2);
  assert.equal(v.reach.of(byQname('shapes::Circle::area').id).hops, 1);
  assert.equal(v.reach.of(byQname('shapes::Canvas::add').id).hops, 2);
  assert.ok(!v.reach.isFocal(byQname('shapes::Circle::area').id), 'pulled in, not in focus');
  assert.equal(v.reach.of(byQname('shapes::Canvas').id), null, 'a container reached only through its members has no distance');
  assert.equal(v.reach.note(byQname('shapes::Circle::area').id), '1 hop from total: total calls it');
  assert.equal(v.reach.note(byQname('shapes::render').id), '1 hop from total: it calls total');
  assert.equal(v.reach.note(total.id), 'In focus, showing 2 hops around it');
  assert.equal(derive().reach.of(total.id), null, 'no focus, no distances');
});

test('where two focuses reach an entity the nearer one counts', () => {
  const v = derive(new FocusRule(m('shapes::Canvas::total'), null, 'both', 2), new FocusRule(m('shapes::Canvas::add'), null, 'both', 1));
  const add = byQname('shapes::Canvas::add');
  assert.ok(v.reach.isFocal(add.id));
  assert.equal(v.reach.of(add.id).hops, 0);
});

test('focus commands change the focus rules in place and leave the rest', () => {
  const store = new Store(g, new Recipe([focus, new ExcludeRule(m('shapes::Label')), new FocusRule(m('shapes::Circle'), null, 'out', 1)]));
  const bus = new CommandBus(store);
  bus.execute(FocusCommand.change((r, i) => i === 0, () => ({ hops: 3 })));
  assert.deepEqual(store.recipe.rules.map((r) => r.op), ['focus', 'exclude', 'focus'], 'positions kept');
  assert.equal(store.recipe.rules[0].hops, 3);
  assert.equal(store.recipe.rules[2].hops, 1);
  bus.execute(FocusCommand.change(() => true, () => ({ direction: 'in' })));
  assert.deepEqual(FocusCommand.rules(store.recipe).map(({ rule }) => rule.direction), ['in', 'in']);
  bus.execute(FocusCommand.remove([byQname('shapes::Circle')]));
  assert.equal(FocusCommand.rules(store.recipe).length, 1);
  bus.execute(FocusCommand.add([new FocusRule(m('shapes::render'))]));
  assert.equal(FocusCommand.rules(store.recipe).length, 2, 'a focus another covers is kept');
  bus.execute(FocusCommand.only([new FocusRule(m('shapes::demo'))]));
  assert.deepEqual(FocusCommand.rules(store.recipe).map(({ rule }) => rule.match.describe()), ['qname shapes::demo']);
  bus.execute(FocusCommand.clear());
  assert.deepEqual(store.recipe.rules.map((r) => r.op), ['exclude'], 'ending the focus keeps the other rules');
  bus.undo();
  assert.equal(FocusCommand.rules(store.recipe).length, 1, 'and one undo brings it back');
});

test('a focus depth steps from 1 to 9 and then to all the way', () => {
  assert.equal(FocusDefaults.step(1, -1), 1);
  assert.equal(FocusDefaults.step(2, 1), 3);
  assert.equal(FocusDefaults.step(FocusDefaults.MAX, 1), FocusRule.ALL);
  assert.equal(FocusDefaults.step(FocusRule.ALL, 1), FocusRule.ALL);
  assert.equal(FocusDefaults.step(FocusRule.ALL, -1), FocusDefaults.MAX);
  assert.equal(FocusDefaults.label(FocusRule.ALL), '∞');
  const d = new FocusDefaults();
  d.hops = 2;
  d.direction = 'out';
  assert.deepEqual(d.rule(m('shapes')).toJSON(), { op: 'focus', match: { qname: 'shapes' }, direction: 'out', hops: 2 });
});
