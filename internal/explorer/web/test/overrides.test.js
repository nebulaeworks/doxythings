import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { RecipeCodec } from '../src/recipe/RecipeCodec.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';
import { RelationsRule } from '../src/recipe/RelationsRule.js';
import { AccessRule } from '../src/recipe/AccessRule.js';
import { EntityOverrideCommand } from '../src/state/EntityOverrideCommand.js';
import { Store } from '../src/state/Store.js';
import { CommandBus } from '../src/state/CommandBus.js';

const g = fixtureGraph();
const deriver = new ViewDeriver();
const m = (qname) => new Matcher({ qname });
const open = Recipe.empty()
  .withRule(new ExpandRule(m('shapes'), 1))
  .withRule(new ExpandRule(m('shapes::Canvas'), 1));
const names = (v) => [...v.nodes.values()].map((n) => n.entity.qname).sort();
const lines = (v, kind) =>
  v.edges.filter((e) => e.kinds.has(kind)).map((e) => `${e.from.entity.name}>${e.to.entity.name}`);

test('a relation kind can be switched off for one entity and what is inside it', () => {
  const before = deriver.derive(g, open);
  assert.ok(lines(before, 'calls').some((l) => l.includes('Canvas') || l.includes('total')));
  const after = deriver.derive(g, open.withRule(new RelationsRule(m('shapes::Canvas'), [], ['calls'])));
  const touching = lines(after, 'calls').filter((l) => /Canvas|observe|total|add|bind/.test(l));
  assert.deepEqual(touching, [], 'no call to or from Canvas or its members is drawn');
  assert.ok(lines(after, 'calls').length > 0, 'other calls still are');
});

test('a relation kind that is off globally can be switched on for one entity', () => {
  const global = open.withSettings({ relations: ['calls', 'inherits'] });
  assert.equal(lines(deriver.derive(g, global), 'owns').length, 0);
  const only = deriver.derive(g, global.withRule(new RelationsRule(m('shapes::Canvas'), ['owns'], [])));
  assert.ok(lines(only, 'owns').length > 0, 'owns shows for Canvas');
  assert.ok(lines(only, 'owns').every((l) => l.includes('Canvas') || /_$|shapes_|label_|title_/.test(l)), 'and only there');
});

test('later relation overrides win over earlier ones', () => {
  const r = open
    .withRule(new RelationsRule(m('shapes::Canvas'), [], ['calls']))
    .withRule(new RelationsRule(m('shapes::Canvas::total'), ['calls'], []));
  const v = deriver.derive(g, r);
  assert.ok(lines(v, 'calls').some((l) => l.startsWith('total')), 'the later rule brings total back');
});

test('access levels hide members globally, and an entity can say otherwise', () => {
  const all = names(deriver.derive(g, open));
  assert.ok(all.some((q) => q.endsWith('::shapes_')), 'a private field is shown by default');
  const noPrivate = open.withSettings({ access: ['public', 'protected'] });
  const hidden = names(deriver.derive(g, noPrivate));
  assert.ok(!hidden.some((q) => q.endsWith('::shapes_')), 'and hidden when private is off');
  assert.ok(hidden.includes('shapes::Canvas'), 'its class stays');
  const back = names(deriver.derive(g, noPrivate.withRule(new AccessRule(m('shapes::Canvas'), ['private'], []))));
  assert.ok(back.some((q) => q.endsWith('::shapes_')), 'the entity shows its private members again');
  const noPublic = names(deriver.derive(g, open.withRule(new AccessRule(m('shapes::Canvas'), [], ['public']))));
  assert.ok(!noPublic.includes('shapes::Canvas::total'), 'or hides its public ones');
  assert.ok(noPublic.includes('shapes::demo'), 'without touching other entities');
});

test('hidden members do not count as hidden contents, and their relations lift to the class', () => {
  const noPrivate = Recipe.empty()
    .withRule(new ExpandRule(m('shapes'), 1))
    .withSettings({ access: ['public', 'protected'] });
  const v = deriver.derive(g, noPrivate);
  const canvas = [...v.nodes.values()].find((n) => n.entity.qname === 'shapes::Canvas');
  const members = g.descendantsOf(canvas.entity);
  const hiddenOnPurpose = members.filter((d) => d.access === 'private').length;
  assert.equal(canvas.hidden, members.length - hiddenOnPurpose, 'only members that could be shown count');
});

test('a view says why an entity is not drawn', () => {
  const r = open.withRule(new ExcludeRule(m('shapes::Canvas'))).withSettings({ access: ['public'] });
  const v = deriver.derive(g, r);
  const by = (q) => g.entities.find((e) => e.qname === q);
  assert.equal(v.hiddenReason(by('shapes::Canvas')), 'excluded');
  assert.equal(v.hiddenReason(by('shapes::Canvas::total')), 'inherited');
  assert.equal(v.hiddenReason(by('shapes::Circle::radius_')), 'access');
  assert.equal(v.hiddenReason(by('shapes::demo')), null);
  assert.equal(v.hiddenReason(by('shapes::generatedOne')), 'generated');
});

test('the override command keeps one rule per entity and removes it when nothing is overridden', () => {
  const store = new Store(g, Recipe.empty());
  const bus = new CommandBus(store);
  bus.execute(new EntityOverrideCommand('relations', 'shapes::Canvas', 'calls', 'hide'));
  bus.execute(new EntityOverrideCommand('relations', 'shapes::Canvas', 'owns', 'show'));
  assert.equal(store.recipe.rules.length, 1);
  assert.deepEqual([store.recipe.rules[0].show, store.recipe.rules[0].hide], [['owns'], ['calls']]);
  bus.execute(new EntityOverrideCommand('relations', 'shapes::Canvas', 'calls', 'inherit'));
  bus.execute(new EntityOverrideCommand('relations', 'shapes::Canvas', 'owns', 'inherit'));
  assert.equal(store.recipe.rules.length, 0, 'the rule goes when nothing is left to override');
  bus.execute(new EntityOverrideCommand('access', 'shapes::Canvas', 'private', 'hide'));
  assert.equal(store.recipe.rules[0].op, 'access');
  bus.undo();
  assert.equal(store.recipe.rules.length, 0, 'each change is one undo step');
});

test('the new rules and settings survive saving to a link', () => {
  const r = Recipe.empty()
    .withRule(new RelationsRule(m('shapes::Canvas'), ['reads'], ['calls']))
    .withRule(new AccessRule(m('shapes::Canvas'), ['private'], ['public']))
    .withSettings({ access: ['public'] });
  const back = RecipeCodec.decode(RecipeCodec.encode(r));
  assert.ok(back.equals(r));
  assert.deepEqual(back.settings.access, ['public']);
  const plain = RecipeCodec.encode(Recipe.empty());
  assert.ok(!atob(plain.replace(/-/g, '+').replace(/_/g, '/')).includes('access'), 'default access is left out');
});
