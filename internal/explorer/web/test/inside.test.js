import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph, byName } from './fixture.js';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { InsideViewBuilder } from '../src/derive/InsideViewBuilder.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { RecipeSettings } from '../src/recipe/RecipeSettings.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { UmlNotation } from '../src/notation/UmlNotation.js';
import { BoxPainter } from '../src/render/BoxPainter.js';

const g = fixtureGraph();
const insides = new InsideViewBuilder(g);
const settings = new RecipeSettings();
const names = (view) => [...view.nodes.values()].map((n) => n.entity.qname);
const lines = (view) => view.edges.map((e) => `${e.from.entity.name} ${e.kind} ${e.to.entity.name}`).sort();

test('the main view leaves out lines between members of one class', () => {
  const recipe = Recipe.empty()
    .withRule(new ExpandRule(new Matcher({ qname: 'shapes' }), 1))
    .withRule(new ExpandRule(new Matcher({ qname: 'shapes::Circle' }), 1))
    .withSettings({ relations: ['calls', 'reads', 'writes'] });
  const view = new ViewDeriver().derive(g, recipe);
  const circle = view.node(byName(g, 'shapes::Circle').id);
  assert.ok(circle.children.length > 0, 'Circle is open');
  assert.ok(
    !view.edges.some((e) => e.from.parent === circle && e.to.parent === circle),
    'no line runs between two of its members',
  );
  assert.ok(view.edges.some((e) => e.to.entity.qname === 'shapes::Circle::area'), 'lines from outside still reach them');
});

test('the inside view shows a class’s members and every line between them', () => {
  const circle = byName(g, 'shapes::Circle');
  assert.ok(insides.available(circle));
  assert.ok(insides.hasLines(circle), 'Circle’s methods use its field');
  assert.ok(!insides.hasLines(byName(g, 'shapes::Shape')), 'Shape’s members do not use each other');
  assert.ok(!insides.available(byName(g, 'shapes::Circle::area')), 'a method has no inside view');
  const { view, outside } = insides.build(circle, settings);
  assert.deepEqual(view.roots.map((r) => r.entity.qname), ['shapes::Circle'], 'one frame, named after the class');
  assert.equal(names(view).at(-1), 'shapes::Circle::radius_', 'fields come after the functions');
  assert.deepEqual(lines(view), [
    'Circle writes radius_',
    'area reads radius_',
    'grow reads radius_',
    'grow writes radius_',
  ], 'reads and writes show although the default filter hides them');
  assert.deepEqual(outside.get(byName(g, 'shapes::Circle::area').id), { in: 1, out: 0 }, 'Canvas::total calls area');
  assert.equal(insides.build(circle, settings.with({ certainty: ['possible'] })).view.edges.length, 0, 'the certainty filter applies');
});

test('inherited members come in frames of their own, below an inherits line', () => {
  const circle = byName(g, 'shapes::Circle');
  assert.deepEqual(insides.bases(circle).map((b) => b.qname), ['shapes::Shape']);
  const { view } = insides.build(circle, settings, { inherited: true });
  assert.deepEqual(view.roots.map((r) => r.entity.qname), ['shapes::Circle', 'shapes::Shape']);
  assert.ok(names(view).includes('shapes::Shape::area'));
  assert.ok(lines(view).includes('Circle inherits Shape'));
});

test('a base class’s private members are not inherited, and lines to them are not outside', () => {
  const graph = GraphLoader.fromData({
    format: 'doxythings-graph',
    version: 1,
    language: 'c++',
    scopeSeparator: '::',
    entityKinds: { class: { class: 'type', label: 'Class' }, method: { class: 'callable', label: 'Method' }, field: { class: 'variable', label: 'Field' } },
    relationKinds: { calls: { category: 'behaviour', label: 'calls' }, inherits: { category: 'structure', label: 'inherits' } },
    entities: [
      { id: 'B', name: 'B', qname: 'B', kind: 'class' },
      { id: 'B.hidden', name: 'hidden', qname: 'B::hidden', kind: 'method', parent: 'B', access: 'private' },
      { id: 'B.open', name: 'open', qname: 'B::open', kind: 'method', parent: 'B', access: 'protected' },
      { id: 'D', name: 'D', qname: 'D', kind: 'class' },
      { id: 'D.run', name: 'run', qname: 'D::run', kind: 'method', parent: 'D', access: 'public' },
    ],
    relations: [
      { kind: 'inherits', from: 'D', to: 'B' },
      { kind: 'calls', from: 'D.run', to: 'B.open' },
      { kind: 'calls', from: 'B.open', to: 'B.hidden' },
    ],
  });
  const builder = new InsideViewBuilder(graph);
  const d = graph.entity('D');
  assert.deepEqual(builder.build(d, settings).outside.get('D.run'), { in: 0, out: 1 }, 'B::open is outside D');
  const { view, outside } = builder.build(d, settings, { inherited: true });
  assert.ok(!view.node('B.hidden'), 'a private member is not inherited');
  assert.ok(lines(view).includes('run calls open'), 'the call to the base class shows');
  assert.deepEqual(outside.get('B.open'), { in: 0, out: 0 }, 'a hidden member of a shown class is not outside');
});

test('a class with an inside view carries a mark that can be clicked', () => {
  const marked = new UmlNotation(g, (text) => text.length * 7, { marked: (e) => insides.hasLines(e) });
  const plain = new UmlNotation(g, (text) => text.length * 7);
  const view = new ViewDeriver().derive(g, Recipe.empty().withRule(new ExpandRule(new Matcher({ qname: 'shapes' }), 1)));
  const circle = view.node(byName(g, 'shapes::Circle').id);
  const shape = view.node(byName(g, 'shapes::Shape').id);
  const { width, height } = marked.size(circle);
  assert.ok(width >= plain.size(circle).width);
  const figure = marked.figure(circle, width, height);
  assert.ok(figure.mark, 'the figure has the mark');
  const name = figure.texts.find((t) => t.text === 'Circle');
  assert.ok(name.x + name.width / 2 < figure.mark.x, 'the centred name clears the mark');
  const long = new UmlNotation(g, (text) => text.length * 20, { marked: () => true });
  const wide = new UmlNotation(g, (text) => text.length * 20);
  assert.ok(long.size(circle).width > wide.size(circle).width, 'a box whose name fills it widens for the mark');
  assert.ok(marked.markAt(circle, figure.mark.x + 2, figure.mark.y + 2, width), 'a click on it is on the mark');
  assert.ok(!marked.markAt(circle, 10, height - 4, width), 'a click elsewhere is not');
  assert.equal(marked.figure(shape, 100, 40).mark, null, 'a class with no lines inside has none');
  const svg = new BoxPainter().svg(figure, width, height, { ink: '#000', muted: '#666', border: '#999', fills: { type: '#fff' } });
  assert.match(svg, /<circle /, 'the painter draws it');
});

test('the inside view’s notation draws members as boxes with their notes', () => {
  const notation = new UmlNotation(g, (text) => text.length * 7, { rows: false, note: (e) => (e.name === 'area' ? '1 in' : '') });
  const { view } = insides.build(byName(g, 'shapes::Circle'), settings);
  const frame = view.roots[0];
  assert.ok(!notation.ownsLayout(frame), 'the class is a frame, not rows');
  const area = view.node(byName(g, 'shapes::Circle::area').id);
  const { width, height } = notation.size(area);
  const texts = notation.figure(area, width, height).texts.map((t) => t.text);
  assert.deepEqual(texts, ['+ area() const : double', '1 in']);
  const grow = view.node(byName(g, 'shapes::Circle::grow').id);
  assert.equal(notation.figure(grow, 100, 26).texts.length, 1, 'no note, no text for it');
});
