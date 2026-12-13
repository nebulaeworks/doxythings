import test from 'node:test';
import assert from 'node:assert/strict';
import { Matcher } from '../src/recipe/Matcher.js';
import { fixtureGraph } from './fixture.js';

const g = fixtureGraph();
const names = (spec) => new Matcher(spec).select(g).map((e) => e.qname);

test('* is one segment, ** is any number including none', () => {
  assert.ok(names({ qname: 'shapes::*' }).includes('shapes::Canvas'));
  assert.ok(!names({ qname: 'shapes::*' }).includes('shapes::Canvas::total'));
  assert.deepEqual(names({ qname: 'shapes::**::total' }), ['shapes::Canvas::total']);
  assert.ok(names({ qname: '**::bump' }).includes('shapes::(anonymous)::bump'));
  assert.ok(names({ qname: 'shapes::**' }).includes('shapes'), '** may match zero segments');
});

test('wildcards work inside a segment', () => {
  assert.deepEqual(names({ qname: 'shapes::C*' }).sort(), ['shapes::Canvas', 'shapes::Circle']);
});

test('kind matches the kind or its core class', () => {
  assert.ok(names({ kind: 'class' }).includes('shapes::Canvas'));
  assert.ok(names({ kind: 'callable' }).includes('shapes::render'));
  assert.ok(!names({ kind: 'class' }).includes('shapes::render'));
});

test('linkage, access and combined conditions', () => {
  assert.deepEqual(names({ linkage: 'internal', kind: 'callable' }), ['shapes::(anonymous)::bump']);
  assert.ok(names({ access: 'private', kind: 'field' }).includes('shapes::Canvas::shapes_'));
  assert.deepEqual(
    names({ qname: 'shapes::Canvas::*', access: 'public', kind: 'method' }).length > 0,
    true,
  );
});

test('file patterns use / and support **', () => {
  assert.ok(names({ file: '**/fixture.cpp' }).length > 0);
  assert.deepEqual(names({ file: 'nothing/**' }), []);
});

test('a matcher saves and describes itself', () => {
  const m = new Matcher({ qname: '**::detail::**', kind: 'class' });
  assert.deepEqual(m.toJSON(), { qname: '**::detail::**', kind: 'class' });
  assert.equal(m.describe(), 'qname **::detail::**, kind class');
});
