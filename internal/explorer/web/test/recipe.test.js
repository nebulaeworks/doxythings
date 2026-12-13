import test from 'node:test';
import assert from 'node:assert/strict';
import { Matcher } from '../src/recipe/Matcher.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { RecipeCodec } from '../src/recipe/RecipeCodec.js';
import { ExcludeRule } from '../src/recipe/ExcludeRule.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { FocusRule } from '../src/recipe/FocusRule.js';
import { CollapseRule } from '../src/recipe/CollapseRule.js';
import { Rule } from '../src/recipe/Rule.js';

const exclude = (q) => new ExcludeRule(new Matcher({ qname: q }));

test('recipes are immutable and changes make new recipes', () => {
  const r0 = Recipe.empty();
  const r1 = r0.withRule(exclude('a'));
  assert.equal(r0.rules.length, 0);
  assert.equal(r1.rules.length, 1);
  assert.throws(() => {
    'use strict';
    r1.rules.push(exclude('b'));
  }, TypeError);
  assert.equal(r1.withRule(exclude('a')), r1, 'a rule already last is not added twice');
  const moved = r1.withRule(exclude('b')).withRule(exclude('a'));
  assert.deepEqual(moved.rules.map((r) => r.match.toJSON().qname), ['b', 'a'], 'an earlier one moves to the end');
  assert.equal(r1.withoutRule(0).rules.length, 0);
  assert.deepEqual(r0.withSettings({ minWeight: 3 }).settings.minWeight, 3);
  assert.equal(r0.settings.minWeight, 1);
});

test('the default settings draw calls, inheritance and ownership', () => {
  assert.deepEqual([...Recipe.empty().settings.relations], ['calls', 'inherits', 'owns']);
});

test('a recipe survives saving and the URL codec', () => {
  const r = Recipe.empty()
    .withRule(exclude('**::detail::**'))
    .withRule(new CollapseRule(new Matcher({ qname: 'a::b' })))
    .withRule(new ExpandRule(new Matcher({ qname: 'kora::ir' }), 2))
    .withRule(new FocusRule(new Matcher({ qname: 'X' }), ['calls'], 'out', 2))
    .withSettings({ minWeight: 2, relations: ['calls'] });
  assert.ok(Recipe.fromJSON(JSON.parse(JSON.stringify(r))).equals(r));
  const text = RecipeCodec.encode(r);
  assert.match(text, /^[A-Za-z0-9_-]+$/, 'only URL-safe characters');
  assert.ok(RecipeCodec.decode(text).equals(r));
});

test('unknown versions and operations fail loudly', () => {
  assert.throws(() => Recipe.fromJSON({ recipe: 99, rules: [] }), /version/);
  assert.throws(
    () => Recipe.fromJSON({ recipe: 1, rules: [{ op: 'frobnicate', match: {} }] }),
    /Unknown recipe rule/,
  );
});

test('Rule is abstract', () => {
  assert.throws(() => new Rule(new Matcher()), /abstract/);
});

test('rules describe themselves', () => {
  assert.equal(exclude('x').describe(), 'exclude qname x');
  assert.equal(
    new ExpandRule(new Matcher({ qname: 'x' }), 2).describe(),
    'expand qname x, depth 2',
  );
  assert.equal(
    new FocusRule(new Matcher({ qname: 'x' }), ['calls'], 'out', 2).describe(),
    'focus qname x, calls out, 2 hops',
  );
});

test('a link leaves out settings that have their default values', () => {
  const plain = RecipeCodec.encode(Recipe.empty().withRule(exclude('a')));
  const changed = RecipeCodec.encode(Recipe.empty().withSettings({ minWeight: 3 }));
  assert.ok(!atob(plain.replace(/-/g, '+').replace(/_/g, '/')).includes('relations'));
  assert.equal(RecipeCodec.decode(changed).settings.minWeight, 3);
  assert.equal(RecipeCodec.decode(plain).settings.showGenerated, false);
  const shown = Recipe.empty().withSettings({ showGenerated: true });
  assert.equal(RecipeCodec.decode(RecipeCodec.encode(shown)).settings.showGenerated, true);
});
