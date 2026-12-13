import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph } from './fixture.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { ConnectionFinder } from '../src/derive/ConnectionFinder.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { Matcher } from '../src/recipe/Matcher.js';

const view = new ViewDeriver().derive(
  fixtureGraph(),
  Recipe.empty().withRule(new ExpandRule(new Matcher({ qname: 'shapes' }), 1)),
);
const id = (qname) => [...view.nodes.values()].find((n) => n.entity.qname === qname).id;
const finder = new ConnectionFinder();
const names = (path) => path.map((e) => `${e.from.entity.name}>${e.to.entity.name}`).join('|');
const ofLink = (c) => c.links[0].paths.map(names).sort();

test('one box: every line to or from it, and no others', () => {
  const c = finder.find(view, [id('shapes::Canvas')]);
  assert.equal(c.links[0].kind, 'neighbours');
  const hops = c.links[0].paths.map((p) => p[0]);
  assert.ok(hops.length >= 4);
  assert.ok(hops.every((h) => h.from.entity.name === 'Canvas' || h.to.entity.name === 'Canvas'));
  const touching = view.edges.filter((e) => e.from.entity.name === 'Canvas' || e.to.entity.name === 'Canvas');
  assert.equal(c.edgeIds.size, touching.length, 'every line of every kind lights up');
});

test('two boxes with lines between them: only those lines', () => {
  const c = finder.find(view, [id('shapes::demo'), id('shapes::render')]);
  assert.equal(c.links[0].kind, 'direct');
  assert.deepEqual(ofLink(c), ['demo>render']);
  assert.deepEqual([...c.edgeIds].length, 1);
});

test('two boxes with no direct line: the shortest chains through other boxes', () => {
  const c = finder.find(view, [id('shapes::demo'), id('shapes::Shape')]);
  assert.equal(c.links[0].kind, 'indirect');
  assert.deepEqual(ofLink(c), ['demo>Canvas|Canvas>Shape', 'demo>Circle|Circle>Shape']);
  assert.ok(c.nodeIds.has(id('shapes::Canvas')), 'the boxes along the way light up too');
  const reversed = finder.find(view, [id('shapes::Shape'), id('shapes::demo')]);
  assert.equal(reversed.links[0].kind, 'indirect', 'the order of selection does not matter');
});

test('boxes joined only by something both use are "shared"', () => {
  const c = finder.find(view, [id('shapes::Circle'), id('shapes::Label')]);
  assert.equal(c.links[0].kind, 'shared');
  assert.deepEqual(ofLink(c), ['Canvas>Circle|Canvas>Label']);
});

test('boxes with no connection say so', () => {
  const original = ConnectionFinder.MAX_HOPS;
  ConnectionFinder.MAX_HOPS = 2; // twice and Shape are three lines apart, whichever way the lines point
  try {
    const c = finder.find(view, [id('shapes::twice'), id('shapes::Shape')]);
    assert.equal(c.links[0].kind, 'none');
    assert.equal(c.any, false);
    assert.equal(c.hasUnconnected, true);
  } finally {
    ConnectionFinder.MAX_HOPS = original;
  }
});

test('three boxes give a link for each pair', () => {
  const c = finder.find(view, [id('shapes::demo'), id('shapes::render'), id('shapes::Shape')]);
  assert.equal(c.links.length, 3);
  assert.deepEqual(c.links.map((l) => l.kind).sort(), ['direct', 'indirect', 'indirect']);
});

test('a container counts what is inside it', () => {
  const open = new ViewDeriver().derive(
    fixtureGraph(),
    Recipe.empty()
      .withRule(new ExpandRule(new Matcher({ qname: 'shapes' }), 1))
      .withRule(new ExpandRule(new Matcher({ qname: 'shapes::Canvas' }), 1)),
  );
  const pick = (q) => [...open.nodes.values()].find((n) => n.entity.qname === q).id;
  const c = finder.find(open, [pick('shapes::Canvas'), pick('shapes::Shape')]);
  assert.equal(c.links[0].kind, 'direct', 'a line from a member counts as a line from the box');
});

test('a selected line lights up with the two boxes it joins; unknown ids are ignored', () => {
  const edge = view.edges[0];
  const c = finder.find(view, [edge.id]);
  assert.deepEqual([...c.edgeIds], [edge.id]);
  assert.deepEqual([...c.nodeIds].sort(), [edge.from.id, edge.to.id].sort());
  assert.equal(finder.find(view, ['nothing']).any, false);
  assert.equal(finder.find(view, []).links.length, 0);
});

test('chains are limited in length', () => {
  const original = ConnectionFinder.MAX_HOPS;
  ConnectionFinder.MAX_HOPS = 1;
  try {
    const c = finder.find(view, [id('shapes::demo'), id('shapes::Shape')]);
    assert.equal(c.links[0].kind, 'none');
  } finally {
    ConnectionFinder.MAX_HOPS = original;
  }
});
