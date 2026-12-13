import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { EntitySearch } from '../src/model/EntitySearch.js';

const search = new EntitySearch(fixtureGraph());
const names = (q) => search.find(q).map((e) => e.qname);

test('an exact qualified name comes first', () => {
  assert.equal(names('shapes::Canvas')[0], 'shapes::Canvas');
});

test('a plain name finds the type before its members and constructors', () => {
  const found = names('Circle');
  assert.equal(found[0], 'shapes::Circle');
  assert.ok(found.length > 1, 'the constructor and other members follow');
});

test('matching ignores case and finds names anywhere in them', () => {
  assert.ok(names('canv').includes('shapes::Canvas'));
  assert.ok(names('TOTAL').some((q) => q.endsWith('::total')));
});

test('a query that matches nothing, or nothing at all, finds nothing', () => {
  assert.deepEqual(names('zzznothing'), []);
  assert.deepEqual(names('   '), []);
});

test('results are capped', () => {
  assert.ok(search.find('s', 3).length <= 3);
});

test('overloads differ in their signature', () => {
  const g = fixtureGraph();
  const found = new EntitySearch(g).find('Circle::Circle');
  assert.ok(found.length >= 1);
  assert.match(found[0].signature, /^\(.*\)/, 'a constructor shows its parameters');
  assert.equal(g.entities.find((e) => e.kind === 'class').signature, '', 'a class has none');
});
