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
