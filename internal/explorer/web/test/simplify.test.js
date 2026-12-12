import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { CollapseRule } from '../src/recipe/CollapseRule.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';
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
  assert.deepEqual(ops(store), ['collapse shapes::Canvas'], 'shapes shows nothing by default, so its rules go');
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

test('rules for other entities, and other kinds of rule, are left alone', () => {
  const { store, bus } = session([expand('shapes'), expand('shapes::Circle')]);
  bus.execute(new AddRuleCommand(new ExcludeRule(m('shapes::Circle'))));
  bus.execute(new AddRuleCommand(collapse('shapes::Canvas')));
  assert.deepEqual(ops(store), ['expand shapes', 'expand shapes::Circle', 'exclude shapes::Circle', 'collapse shapes::Canvas']);
});

test('removing a rule or replacing the recipe keeps exactly what was asked for', () => {
  const { store, bus } = session([expand('shapes'), expand('shapes::Canvas'), collapse('shapes::Canvas'), expand('shapes::Circle')]);
  bus.execute(new RemoveRuleCommand(3));
  assert.equal(store.recipe.rules.length, 3);
  bus.execute(new ReplaceRecipeCommand(new Recipe([expand('shapes'), collapse('shapes')])));
  assert.equal(store.recipe.rules.length, 2);
});
