import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { CollapseRule } from '../src/recipe/CollapseRule.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';
import { FocusRule } from '../src/recipe/FocusRule.js';
import { RelationsRule } from '../src/recipe/RelationsRule.js';
import { Store } from '../src/state/Store.js';
import { CommandBus } from '../src/state/CommandBus.js';
import { AddRuleCommand } from '../src/state/AddRuleCommand.js';
import { RemoveRuleCommand } from '../src/state/RemoveRuleCommand.js';
import { ReplaceRecipeCommand } from '../src/state/ReplaceRecipeCommand.js';

const m = (qname) => new Matcher({ qname });
const expand = (q, depth = 1) => new ExpandRule(m(q), depth);
const collapse = (q) => new CollapseRule(m(q));
const ops = (store) => store.recipe.rules.map((r) => `${r.op} ${r.match.toJSON().qname}`);
const session = (rules = []) => {
  const store = new Store(fixtureGraph(), new Recipe(rules));
  return { store, bus: new CommandBus(store) };
};

test('collapsing what was expanded removes both when nothing is left to show', () => {
  const { store, bus } = session([expand('shapes')]);
  bus.execute(new AddRuleCommand(expand('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes', 'expand shapes::Canvas']);
  bus.execute(new AddRuleCommand(collapse('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes'], 'a closed class is the default, so no rule is needed');
  bus.undo();
  assert.deepEqual(ops(store), ['expand shapes', 'expand shapes::Canvas'], 'and undo brings both back');
});

test('a collapse that still changes the view is kept', () => {
  const { store, bus } = session();
  bus.execute(new AddRuleCommand(expand('shapes', 2)));
  bus.execute(new AddRuleCommand(collapse('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes', 'collapse shapes::Canvas'], 'the deep expand opened Canvas');
  bus.execute(new AddRuleCommand(expand('shapes')));
  bus.execute(new AddRuleCommand(collapse('shapes')));
  assert.deepEqual(ops(store), [], 'once shapes is closed, nothing inside it matters, and closed is its default');
});

test('expanding again after a collapse works, and leaves one rule', () => {
  const { store, bus } = session([expand('shapes')]);
  bus.execute(new AddRuleCommand(expand('shapes::Canvas')));
  bus.execute(new AddRuleCommand(collapse('shapes::Canvas')));
  bus.execute(new AddRuleCommand(expand('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes', 'expand shapes::Canvas']);
  const { store: s2, bus: b2 } = session([expand('shapes'), expand('shapes::Canvas'), collapse('shapes::Canvas')]);
  b2.execute(new AddRuleCommand(expand('shapes::Canvas')));
  assert.deepEqual(ops(s2), ['expand shapes', 'expand shapes::Canvas'], 'an old collapse no longer blocks it');
});

test('a deeper expand replaces a shallower one of the same entity', () => {
  const { store, bus } = session([expand('shapes')]);
  bus.execute(new AddRuleCommand(expand('shapes', 2)));
  assert.equal(store.recipe.rules.length, 1);
  assert.equal(store.recipe.rules[0].depth, 2);
});

test('collapsing what is closed changes nothing; what is excluded keeps its rules for later', () => {
  const { store, bus } = session([expand('shapes'), expand('shapes::Circle')]);
  bus.execute(new AddRuleCommand(new ExcludeRule(m('shapes::Circle'))));
  bus.execute(new AddRuleCommand(collapse('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes', 'expand shapes::Circle', 'exclude shapes::Circle'], 'including Circle again shows it open');
});

test('removing a rule or replacing the recipe keeps exactly what was asked for', () => {
  const { store, bus } = session([expand('shapes'), expand('shapes::Canvas'), collapse('shapes::Canvas'), expand('shapes::Circle')]);
  bus.execute(new RemoveRuleCommand(3));
  assert.equal(store.recipe.rules.length, 3);
  bus.execute(new ReplaceRecipeCommand(new Recipe([expand('shapes'), collapse('shapes')])));
  assert.equal(store.recipe.rules.length, 2);
});

test('rules that a focus makes irrelevant are dropped, whatever their order', () => {
  const { store, bus } = session([expand('shapes'), expand('shapes::Canvas'), expand('shapes::Circle')]);
  bus.execute(new AddRuleCommand(new FocusRule(m('shapes::Canvas::total'), null, 'both', 1)));
  assert.deepEqual(ops(store), ['focus shapes::Canvas::total'], 'inside a focus every box shows what it needs to');
  bus.undo();
  assert.equal(store.recipe.rules.length, 3, 'and undo brings them back');
});

test('of two rules doing the same job the later stays', () => {
  const { store, bus } = session([expand('shapes', 2)]);
  bus.execute(new AddRuleCommand(expand('shapes::Canvas')));
  const kept = ops(store);
  assert.ok(kept.includes('expand shapes'), `the deep expand still opens Circle and the rest: ${kept}`);
  assert.ok(!kept.includes('expand shapes::Canvas'), 'the new expand adds nothing, so it goes');
});

test('an exclude of something already hidden goes; overrides stay even when idle', () => {
  const { store, bus } = session([expand('shapes')]);
  bus.execute(new AddRuleCommand(new ExcludeRule(m('shapes::nothing::here'))));
  assert.deepEqual(ops(store), ['expand shapes'], 'an exclude that matches nothing changes nothing');
  bus.execute(new AddRuleCommand(new RelationsRule(m('shapes::Canvas'), [], ['throws'])));
  assert.ok(ops(store).includes('relations shapes::Canvas'), 'a per-entity override is a setting and stays');
});

test('following a link is a step that undo takes back, selection and all', async () => {
  const { NavigateCommand } = await import('../src/state/NavigateCommand.js');
  const { SelectCommand } = await import('../src/state/SelectCommand.js');
  const { ViewDeriver } = await import('../src/derive/ViewDeriver.js');
  const { store, bus } = session([expand('shapes')]);
  const view = () => new ViewDeriver().derive(store.graph, store.recipe);
  const id = (q) => store.graph.entities.find((e) => e.qname === q).id;
  bus.execute(new SelectCommand(id('shapes::Canvas')));
  assert.equal(bus.depth, 0, 'a plain click is not a step');
  bus.execute(new NavigateCommand(id('shapes::Shape'), view()));
  assert.deepEqual(store.selection.ids, [id('shapes::Shape')]);
  assert.equal(bus.depth, 1, 'a link is, even when nothing needs revealing');
  bus.execute(new NavigateCommand(id('shapes::Canvas::total'), view()));
  assert.ok(ops(store).includes('expand shapes::Canvas'), 'a link reveals what it points at');
  bus.undo();
  assert.deepEqual(store.selection.ids, [id('shapes::Shape')], 'undo goes back to where the link was followed from');
  assert.deepEqual(ops(store), ['expand shapes']);
  bus.undo();
  assert.deepEqual(store.selection.ids, [id('shapes::Canvas')]);
  bus.redo();
  assert.deepEqual(store.selection.ids, [id('shapes::Shape')], 'and redo follows it again');
});
