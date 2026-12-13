import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureGraph, byName } from './fixture.js';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { InsideViewBuilder } from '../src/derive/InsideViewBuilder.js';
import { ClassAnalysis } from '../src/derive/ClassAnalysis.js';
import { Cycles } from '../src/derive/Cycles.js';
import { Heat } from '../src/derive/Heat.js';
import { LineTip } from '../src/ui/LineTip.js';
import { FocusRule } from '../src/recipe/FocusRule.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { RuleFactory } from '../src/recipe/RuleFactory.js';
import { RecipeSettings } from '../src/recipe/RecipeSettings.js';

const g = fixtureGraph();
const settings = new RecipeSettings();
const lines = (view) => view.edges.map((e) => `${e.from.entity.name} ${e.kind} ${e.to.entity.name}`).sort();

test('neighbours draw what is outside the class, a member of another class as that class', () => {
  const circle = byName(g, 'shapes::Circle');
  const { view } = new InsideViewBuilder(g).build(circle, settings, { neighbours: true });
  assert.ok(view.node(byName(g, 'shapes::Canvas').id), 'Canvas, whose total calls area, is drawn');
  assert.ok(!view.node(byName(g, 'shapes::Canvas::total').id), 'as the class, not the member');
  assert.ok(lines(view).includes('Canvas calls area'));
});

test('kinds turned off are left out of the lines and the counts, but still offered', () => {
  const circle = byName(g, 'shapes::Circle');
  const builder = new InsideViewBuilder(g);
  const all = builder.build(circle, settings);
  const some = builder.build(circle, settings, { hidden: new Set(['reads']) });
  assert.ok(all.kinds.has('reads') && some.kinds.has('reads'), 'reads stays on offer');
  assert.ok(!some.view.edges.some((e) => e.kind === 'reads'));
  assert.ok(some.view.edges.some((e) => e.kind === 'writes'));
  const area = byName(g, 'shapes::Circle::area').id;
  assert.deepEqual(builder.build(circle, settings, { hidden: new Set(['calls']) }).outside.get(area), { in: 0, out: 0 });
});

const cls = GraphLoader.fromData({
  format: 'doxythings-graph',
  version: 1,
  language: 'c++',
  scopeSeparator: '::',
  entityKinds: {
    class: { class: 'type', label: 'Class' },
    constructor: { class: 'callable', label: 'Constructor' },
    method: { class: 'callable', label: 'Method' },
    function: { class: 'callable', label: 'Function' },
    field: { class: 'variable', label: 'Field' },
  },
  relationKinds: {
    calls: { category: 'behaviour', label: 'calls' },
    reads: { category: 'data', label: 'reads' },
    writes: { category: 'data', label: 'writes' },
  },
  entities: [
    { id: 'K', name: 'K', qname: 'K', kind: 'class' },
    { id: 'K.K', name: 'K', qname: 'K::K', kind: 'constructor', parent: 'K', access: 'public' },
    { id: 'K.a', name: 'a_', qname: 'K::a_', kind: 'field', parent: 'K', access: 'private' },
    { id: 'K.b', name: 'b_', qname: 'K::b_', kind: 'field', parent: 'K', access: 'private' },
    { id: 'K.c', name: 'c_', qname: 'K::c_', kind: 'field', parent: 'K', access: 'private' },
    { id: 'K.m1', name: 'm1', qname: 'K::m1', kind: 'method', parent: 'K', access: 'public', sig: 'void ()' },
    { id: 'K.helper', name: 'helper', qname: 'K::helper', kind: 'method', parent: 'K', access: 'private', sig: 'int ()' },
    { id: 'K.unused', name: 'unused', qname: 'K::unused', kind: 'method', parent: 'K', access: 'private', sig: 'void ()' },
    { id: 'K.getX', name: 'getX', qname: 'K::getX', kind: 'method', parent: 'K', access: 'public', sig: 'int ()' },
    { id: 'K.getY', name: 'getY', qname: 'K::getY', kind: 'method', parent: 'K', access: 'public', sig: 'int () const' },
    { id: 'K.util', name: 'util', qname: 'K::util', kind: 'method', parent: 'K', access: 'public', sig: 'int (int)' },
    { id: 'K.pub', name: 'pub', qname: 'K::pub', kind: 'method', parent: 'K', access: 'public', sig: 'void ()' },
    { id: 'X', name: 'x', qname: 'x', kind: 'function' },
  ],
  relations: [
    { kind: 'writes', from: 'K.K', to: 'K.a' },
    { kind: 'writes', from: 'K.m1', to: 'K.b' },
    { kind: 'calls', from: 'K.m1', to: 'K.helper' },
    { kind: 'reads', from: 'K.helper', to: 'K.c' },
    { kind: 'calls', from: 'K.m1', to: 'K.pub' },
    { kind: 'reads', from: 'K.getX', to: 'K.a' },
    { kind: 'reads', from: 'K.getY', to: 'K.a' },
    { kind: 'calls', from: 'X', to: 'K.m1' },
    { kind: 'calls', from: 'X', to: 'K.getX' },
    { kind: 'calls', from: 'X', to: 'K.getY' },
    { kind: 'calls', from: 'X', to: 'K.util' },
  ],
});

test('the analysis points out what a developer would want to know', () => {
  const k = cls.entity('K');
  const builder = new InsideViewBuilder(cls);
  const found = new ClassAnalysis(cls).analyse(k, builder.members(k));
  const said = (id) => found.findings.filter((f) => f.id === id).map((f) => f.short).sort();
  assert.deepEqual(said('K.a'), ['set once'], 'only the constructor sets a_');
  assert.deepEqual(said('K.b'), ['never read'], 'b_ is written but never read');
  assert.deepEqual(said('K.c'), []);
  assert.deepEqual(said('K.helper'), ['const?', 'one caller'], 'only m1 uses helper, which changes nothing');
  assert.deepEqual(said('K.unused'), ['static?', 'unused']);
  assert.deepEqual(said('K.getX'), ['const?'], 'getX changes nothing and is not const');
  assert.deepEqual(said('K.getY'), [], 'getY is const already');
  assert.deepEqual(said('K.util'), ['static?'], 'util uses nothing of the object');
  assert.deepEqual(said('K.pub'), ['private?', 'static?'], 'only m1 uses pub');
  assert.deepEqual(said('K.m1'), [], 'm1 changes b_ and is used from outside');
  assert.equal(found.findings.find((f) => f.id === 'K.b').level, 'warn');
  assert.equal(found.groupCount, 2, 'm1 and what it uses; the getters and a_');
  assert.equal(found.alone, 2, 'unused and util touch no other member');
  assert.equal(found.groups.get('K.getX'), found.groups.get('K.a'));
  assert.notEqual(found.groups.get('K.getX'), found.groups.get('K.m1'));
  assert.ok(!found.groups.has('K.K'), 'constructors are left out of the groups');
});

test('a class that works as one group is not tinted', () => {
  const circle = byName(g, 'shapes::Circle');
  const found = new ClassAnalysis(g).analyse(circle, new InsideViewBuilder(g).members(circle));
  assert.equal(found.groupCount, 1);
  assert.equal(found.groups.size, 0);
  assert.deepEqual(found.findings, [], 'nothing stands out in Circle');
});

const view = (pairs, weights = {}) => {
  const node = (id) => ({ id, entity: { name: id } });
  const nodes = new Map();
  const get = (id) => nodes.get(id) ?? nodes.set(id, node(id)).get(id);
  const edges = pairs.map(([a, b]) => ({ id: `${a}|${b}`, from: get(a), to: get(b), weight: weights[`${a}|${b}`] ?? 1 }));
  return { edges, nodes, node: (id) => nodes.get(id) ?? null };
};

test('cycles are the groups of boxes that reach each other, largest first', () => {
  const v = view([['a', 'b'], ['b', 'a'], ['b', 'c'], ['x', 'y'], ['y', 'z'], ['z', 'x'], ['c', 'd']]);
  const found = Cycles.find(v);
  assert.deepEqual(found.map((c) => [...c.nodeIds].sort()), [['x', 'y', 'z'], ['a', 'b']]);
  assert.deepEqual([...found[1].edgeIds].sort(), ['a|b', 'b|a']);
  assert.deepEqual(Cycles.find(view([['a', 'b'], ['b', 'c']])), [], 'a chain is no cycle');
});

test('heat counts the weight of the lines into or out of each box', () => {
  const v = view([['a', 'b'], ['c', 'b'], ['b', 'd']], { 'c|b': 4 });
  assert.deepEqual(Object.fromEntries(Heat.measure(v, 'in').values), { b: 5, d: 1 });
  assert.equal(Heat.measure(v, 'out').max, 4);
  assert.equal(Heat.glows(v, 'none').size, 0);
  const glows = Heat.glows(v, 'in');
  assert.ok(glows.get('b').opacity > glows.get('d').opacity, 'the busiest glows deepest');
});

test('a line’s note says what it is, how sure, and where', () => {
  const edge = {
    from: { entity: { name: 'Canvas' } },
    to: { entity: { name: 'Shape' } },
    kind: 'calls',
    weight: 3,
    certainty: 'possible',
    relations: [{ sites: [{ file: 'a.cpp', line: 1 }, { file: 'a.cpp', line: 2 }] }, { sites: [{ file: 'b.cpp', line: 3 }] }],
  };
  assert.deepEqual(LineTip.describe(g, edge), ['Canvas calls Shape ×3', 'certainty: possible', 'a.cpp:1, a.cpp:2, and 1 more']);
});

test('focusing on what depends on something follows lines in all the way', () => {
  const rule = new FocusRule(new Matcher({ qname: 'shapes::Shape' }), null, 'in', FocusRule.ALL);
  assert.match(rule.describe(), /in, all the way$/);
  assert.equal(RuleFactory.fromJSON(JSON.parse(JSON.stringify(rule))).hops, FocusRule.ALL, 'and survives a link');
});

test('const is not suggested beside a const twin, nor inside a template', () => {
  const graph = GraphLoader.fromData({
    format: 'doxythings-graph',
    version: 1,
    language: 'c++',
    scopeSeparator: '::',
    entityKinds: {
      class: { class: 'type', label: 'Class' },
      'class-template': { class: 'type', label: 'Class template' },
      method: { class: 'callable', label: 'Method' },
      field: { class: 'variable', label: 'Field' },
    },
    relationKinds: { reads: { category: 'data', label: 'reads' } },
    entities: [
      { id: 'S', name: 'S', qname: 'S', kind: 'class' },
      { id: 'S.v', name: 'v_', qname: 'S::v_', kind: 'field', parent: 'S', access: 'private' },
      { id: 'S.b1', name: 'begin', qname: 'S::begin', kind: 'method', parent: 'S', access: 'public', sig: 'auto ()' },
      { id: 'S.b2', name: 'begin', qname: 'S::begin', kind: 'method', parent: 'S', access: 'public', sig: 'auto () const' },
      { id: 'T', name: 'T', qname: 'T', kind: 'class-template', attrs: { template: true } },
      { id: 'T.v', name: 'v_', qname: 'T::v_', kind: 'field', parent: 'T', access: 'private' },
      { id: 'T.add', name: 'add', qname: 'T::add', kind: 'method', parent: 'T', access: 'public', sig: 'void (int)' },
    ],
    relations: [
      { kind: 'reads', from: 'S.b1', to: 'S.v' },
      { kind: 'reads', from: 'S.b2', to: 'S.v' },
      { kind: 'reads', from: 'T.add', to: 'T.v' },
    ],
  });
  const builder = new InsideViewBuilder(graph);
  const analysis = new ClassAnalysis(graph);
  for (const id of ['S', 'T']) {
    const type = graph.entity(id);
    const shorts = analysis.analyse(type, builder.members(type)).findings.map((f) => f.short);
    assert.ok(!shorts.includes('const?') && !shorts.includes('static?'), `${id}: ${shorts}`);
  }
});

test('hidden generated entities are neither neighbours nor counted', () => {
  const graph = GraphLoader.fromData({
    format: 'doxythings-graph',
    version: 1,
    language: 'c++',
    scopeSeparator: '::',
    entityKinds: { class: { class: 'type', label: 'Class' }, method: { class: 'callable', label: 'Method' }, function: { class: 'callable', label: 'Function' } },
    relationKinds: { calls: { category: 'behaviour', label: 'calls' } },
    entities: [
      { id: 'C', name: 'C', qname: 'C', kind: 'class' },
      { id: 'C.run', name: 'run', qname: 'C::run', kind: 'method', parent: 'C', access: 'public' },
      { id: 'test', name: 'TEST_1', qname: 'TEST_1', kind: 'function', tags: ['generated'] },
      { id: 'user', name: 'user', qname: 'user', kind: 'function' },
    ],
    relations: [
      { kind: 'calls', from: 'test', to: 'C.run' },
      { kind: 'calls', from: 'user', to: 'C.run' },
    ],
  });
  const builder = new InsideViewBuilder(graph);
  const hidden = builder.build(graph.entity('C'), settings, { neighbours: true });
  assert.deepEqual(hidden.outside.get('C.run'), { in: 1, out: 0 });
  assert.ok(hidden.view.node('user') && !hidden.view.node('test'));
  const shown = builder.build(graph.entity('C'), settings.with({ showGenerated: true }), { neighbours: true });
  assert.deepEqual(shown.outside.get('C.run'), { in: 2, out: 0 });
});
