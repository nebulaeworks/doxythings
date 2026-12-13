import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { Measures } from '../src/derive/Measures.js';
import { Heat } from '../src/derive/Heat.js';
import { ClassAnalysis } from '../src/derive/ClassAnalysis.js';

/**
 * A graph of a class with three methods: simple and tested, complex and
 * half tested, and never compiled into a test; plus a function outside
 * any coverage report.
 *
 * @param {boolean} covered Whether to attach coverage.
 * @return {Graph} The graph.
 */
const graph = (covered = true) =>
  GraphLoader.fromData({
    format: 'doxythings-graph',
    version: 1,
    language: 'c++',
    scopeSeparator: '::',
    entityKinds: {
      namespace: { class: 'scope', label: 'Namespace' },
      class: { class: 'type', label: 'Class' },
      method: { class: 'callable', label: 'Method' },
      function: { class: 'callable', label: 'Function' },
    },
    relationKinds: {},
    entities: [
      { id: 'N', name: 'N', qname: 'N', kind: 'namespace' },
      { id: 'C', name: 'C', qname: 'N::C', kind: 'class', parent: 'N' },
      {
        id: 'C::easy', name: 'easy', qname: 'C::easy', kind: 'method', parent: 'C',
        def: { file: 'c.cpp', line: 1, endLine: 3 }, metrics: { complexity: 1, depth: 0 },
        coverage: covered ? { lines: 2, covered: 2, calls: 5 } : undefined,
      },
      {
        id: 'C::hard', name: 'hard', qname: 'C::hard', kind: 'method', parent: 'C',
        def: { file: 'c.cpp', line: 5, endLine: 24 }, metrics: { complexity: 6, depth: 3 },
        coverage: covered ? { lines: 16, covered: 8, calls: 1, branches: 4, branchesTaken: 3 } : undefined,
      },
      {
        id: 'C::never', name: 'never', qname: 'C::never', kind: 'method', parent: 'C',
        def: { file: 'c.h', line: 10, endLine: 13 }, metrics: { complexity: 2, depth: 1 },
        coverage: covered ? { lines: 0, covered: 0 } : undefined,
      },
      {
        id: 'C::huge', name: 'huge', qname: 'C::huge', kind: 'method', parent: 'C', access: 'public',
        def: { file: 'c.cpp', line: 30, endLine: 130 }, metrics: { complexity: 25, depth: 6 },
        coverage: covered ? { lines: 80, covered: 16 } : undefined,
      },
      { id: 'f', name: 'f', qname: 'f', kind: 'function', def: { file: 'f.cpp', line: 1 }, metrics: { complexity: 3, depth: 1 } },
    ],
    relations: [],
    coverage: covered ? { format: 'lcov', lines: { 'c.cpp': [[2, 5], [6, 0]] } } : undefined,
  });

/**
 * A view of boxes for entities of a graph, as Heat reads it: its nodes by
 * id, as View holds them.
 *
 * @param {Graph} g The graph.
 * @param {string[]} ids The boxes.
 * @return {object} The view.
 */
const view = (g, ids) => {
  const nodes = new Map(
    ids.map((id) => {
      const entity = g.entity(id);
      return [id, { id, entity, kindClass: g.kindClass(entity), children: [] }];
    }),
  );
  for (const n of nodes.values()) nodes.get(n.entity.parent)?.children.push(n);
  return { edges: [], nodes };
};

test('a function measures its complexity, length, coverage and risk', () => {
  const g = graph();
  const hard = g.entity('C::hard');
  assert.equal(Measures.complexity(hard), 6);
  assert.equal(Measures.size(hard), 20);
  assert.equal(Measures.covered(hard), 0.5);
  assert.equal(Measures.untested(hard), 8);
  assert.equal(Measures.risk(hard), 36 * 0.125 + 6, 'c² (1 - t)³ + c');
  assert.equal(Measures.size(g.entity('f')), 1, 'a one-line function');
  assert.equal(Measures.describe(hard), 'complexity 6 · 20 lines · nesting 3');
  assert.equal(Measures.describeCoverage(hard), '50% covered (8 of 16 lines) · called 1× · branches 3 of 4');
});

test('a function never compiled into a test is wholly untested; one outside the report is unknown', () => {
  const g = graph();
  const never = g.entity('C::never');
  assert.equal(Measures.covered(never), 0);
  assert.equal(Measures.untested(never), 4, 'all its lines');
  assert.equal(Measures.risk(never), 4 + 2);
  assert.equal(Measures.describeCoverage(never), 'never run: not compiled into any test');
  const f = g.entity('f');
  assert.equal(Measures.covered(f), null);
  assert.equal(Measures.risk(f), null);
  assert.equal(Measures.describeCoverage(f), '');
  assert.equal(Measures.describe(g.entity('C')), '', 'a class has no body');
});

test('a box glows by the functions in it: the worst complexity, the total of lines', () => {
  const g = graph();
  const v = view(g, ['C', 'C::easy', 'f']);
  assert.deepEqual(Object.fromEntries(Heat.measure(v, 'complexity', g).values), { C: 25, f: 3 }, 'easy is not complex');
  assert.deepEqual(Object.fromEntries(Heat.measure(v, 'size', g).values), { C: 128, 'C::easy': 3, f: 1 });
  assert.deepEqual(Object.fromEntries(Heat.measure(v, 'untested', g).values), { C: 76 }, 'f has no coverage');
  assert.equal(Heat.measure(v, 'risk', g).max, Math.round(625 * 0.8 ** 3 + 25));
  assert.equal(Heat.measure(v, 'complexity').values.size, 0, 'without the graph there is nothing to measure');
  assert.equal(Heat.glows(v, 'risk', g).get('C').colour, '--heat-warn');
  assert.equal(Heat.glows(v, 'complexity', g).get('C').colour, '--heat');
});

test('the coverage measures are offered only when the graph has coverage', () => {
  assert.deepEqual(Heat.available(graph(true)), Heat.MODES);
  assert.deepEqual(Heat.available(graph(false)), ['none', 'in', 'out', 'complexity', 'size']);
  assert.deepEqual([...graph(true).coverageOf('c.cpp')], [[2, 5], [6, 0]]);
  assert.equal(graph(true).coverageOf('x.cpp').size, 0);
  assert.equal(Heat.meaning('none'), '');
});

test('the inside view points out complex, untested and risky methods', () => {
  const g = graph();
  const C = g.entity('C');
  const found = (cov) => {
    const graphOf = graph(cov);
    const members = graphOf.childrenOf(graphOf.entity('C'));
    return new ClassAnalysis(graphOf)
      .analyse(graphOf.entity('C'), members)
      .findings.filter((f) => ['untested', 'risky'].includes(f.short) || f.short.startsWith('complex'))
      .map((f) => `${f.id} ${f.level} ${f.short}`)
      .sort();
  };
  assert.ok(C);
  assert.deepEqual(found(true), ['C::huge warn complex (25)', 'C::huge warn risky', 'C::never warn untested']);
  assert.deepEqual(found(false), ['C::huge warn complex (25)'], 'without coverage only the complexity is known');
});

test('a namespace glows by what is in it when it is drawn closed, and leaves it to the boxes inside otherwise', () => {
  const g = graph();
  assert.deepEqual(Object.fromEntries(Heat.measure(view(g, ['N']), 'complexity', g).values), { N: 25 });
  assert.deepEqual(Object.fromEntries(Heat.measure(view(g, ['N', 'C']), 'complexity', g).values), { C: 25 });
});
