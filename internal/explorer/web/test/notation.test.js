import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph, byName } from './fixture.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { UmlNotation } from '../src/notation/UmlNotation.js';
import { UmlText } from '../src/notation/UmlText.js';
import { BoxPainter } from '../src/render/BoxPainter.js';
import { RelationStyle } from '../src/render/RelationStyle.js';

const g = fixtureGraph();
const notation = new UmlNotation(g, (text) => text.length * 7);
const uml = new UmlText(g);
const expand = (qname) => new ExpandRule(new Matcher({ qname }), 1);
const node = (view, qname) => [...view.nodes.values()].find((n) => n.entity.qname === qname);

test('members are written as UML writes them', () => {
  assert.equal(uml.member(byName(g, 'shapes::Shape::area')), '+ area() const : double');
  assert.ok(uml.style(byName(g, 'shapes::Shape::area')).italic, 'a pure virtual function is in italics');
  assert.match(uml.member(byName(g, 'shapes::Canvas::shapes_')), /^- shapes_ : std::vector</);
  assert.equal(uml.member(byName(g, 'shapes::(anonymous)::counter')), 'counter : int', 'no mark without access');
  assert.equal(uml.stereotype(byName(g, 'shapes::Shape')), '');
  assert.deepEqual(UmlText.splitSignature('double (int) const'), { returns: 'double', params: '(int) const' });
});

test('a closed class is its name over an ellipsis; an open one has compartments', () => {
  const view = new ViewDeriver().derive(g, Recipe.empty().withRule(expand('shapes')));
  const canvas = node(view, 'shapes::Canvas');
  const { width, height } = notation.size(canvas);
  const closed = notation.figure(canvas, width, height);
  assert.equal(closed.shape, 'class');
  assert.equal(closed.rules.length, 1, 'one line, between the name and the body');
  assert.deepEqual(closed.texts.map((t) => t.text), ['Canvas', '…']);
  const open = new ViewDeriver().derive(g, Recipe.empty().withRule(expand('shapes')).withRule(expand('shapes::Canvas')));
  const opened = node(open, 'shapes::Canvas');
  const size = notation.size(opened);
  const figure = notation.figure(opened, size.width, size.height);
  assert.ok(figure.rules.length >= 2, 'attributes and operations each have a compartment');
  assert.ok(notation.anchors(opened).length === opened.children.length, 'whose members are rows');
});

test('a namespace is a package; an open one has its name in the tab', () => {
  const closed = node(new ViewDeriver().derive(g, Recipe.empty()), 'shapes');
  const open = node(new ViewDeriver().derive(g, Recipe.empty().withRule(expand('shapes'))), 'shapes');
  const f1 = notation.figure(closed, 100, 40);
  const f2 = notation.figure(open, 400, 300);
  assert.equal(f1.shape, 'package');
  assert.equal(f2.shape, 'package');
  assert.ok(f2.tab.height > f1.tab.height);
  assert.ok(notation.padding(open).top > f2.tab.height, 'what is inside starts below the tab');
});

test('long text is cut short', () => {
  const narrow = new UmlNotation(g, (text) => text.length * 50);
  const view = new ViewDeriver().derive(g, Recipe.empty().withRule(expand('shapes')));
  const figure = narrow.figure(node(view, 'shapes::render'), 300, 30);
  assert.ok(figure.texts.some((t) => t.text.endsWith('…')));
});

test('the painter escapes text and sizes the picture to the box', () => {
  const svg = new BoxPainter().svg(
    { shape: 'item', fill: 'callable', rounded: true, open: false, tab: null, rules: [],
      texts: [{ text: 'f<T>&', x: 5, y: 5, anchor: 'start', size: 12, bold: false, italic: false, underline: false, muted: false }] },
    120.4, 26, { ink: '#000', muted: '#666', border: '#999', fills: { callable: '#fff', other: '#eee' } },
  );
  assert.match(svg, /width="120" height="26"/);
  assert.match(svg, /f&lt;T&gt;&amp;/);
});

test('every kind with a style differs from every other', () => {
  const look = (k) => JSON.stringify({ ...RelationStyle.of(k, ''), colour: undefined });
  const colourOf = (k) => RelationStyle.of(k, '').colour;
  const kinds = RelationStyle.kinds;
  for (let i = 0; i < kinds.length; i++)
    for (let j = i + 1; j < kinds.length; j++)
      assert.ok(look(kinds[i]) !== look(kinds[j]) || colourOf(kinds[i]) !== colourOf(kinds[j]), `${kinds[i]} and ${kinds[j]}`);
  assert.equal(RelationStyle.of('mystery', 'behaviour').colour, '--edge-behaviour');
});

test('parameter types are split at the top level only', () => {
  assert.deepEqual(UmlText.parameterTypes('void (std::map<int, int>, double) const'), ['std::map<int, int>', 'double']);
  assert.deepEqual(UmlText.parameterTypes('int ()'), []);
  assert.deepEqual(UmlText.parameterTypes('int (void)'), []);
  assert.deepEqual(UmlText.parameterTypes('void (void (*)(int, int), char)'), ['void (*)(int, int)', 'char']);
  assert.deepEqual(UmlText.parameterTypes(''), []);
});
