import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { SourceText } from '../src/model/SourceText.js';
import { SourceStore } from '../src/model/SourceStore.js';
import { Flowchart } from '../src/derive/Flowchart.js';
import { FlowCoverage } from '../src/derive/FlowCoverage.js';
import { CodeHighlighter } from '../src/notation/CodeHighlighter.js';
import { byName } from './fixture.js';

const graph = GraphLoader.fromData(JSON.parse(readFileSync(new URL('../testdata/flow.graph.json', import.meta.url), 'utf8')));
const source = new SourceText(readFileSync(new URL('../../../../testdata/explorer/cpp/flow.cpp', import.meta.url), 'utf8'));

/**
 * The ways of a flowchart as "from -label-> to", by the boxes' labels.
 *
 * @param {{nodes: object[], edges: object[]}} chart The flowchart.
 * @return {string[]} The ways.
 */
const ways = (chart) => {
  const label = new Map(chart.nodes.map((n) => [n.id, n.label.replace(/\n/g, ' ')]));
  return chart.edges.map((e) => `${label.get(e.from)} ${e.label ? `-${e.label}->` : '->'} ${label.get(e.to)}`);
};

test('source text is sliced by UTF-8 byte offsets from a line, and knows their lines', () => {
  const s = new SourceText('// é\nint f() {\n  return 1;\n}\n');
  assert.equal(s.slice(2, [0, 7]), 'int f()');
  assert.equal(s.slice(1, [3, 5]), 'é', 'é is two bytes');
  assert.deepEqual(s.linesOf(2, [12, 21]), [3, 3]);
  assert.deepEqual(s.linesOf(2, [0, 24]), [2, 4], 'the line end after the brace is not a line of its own');
  assert.deepEqual(s.linesOf(2, [0, 12]), [2, 2], 'nor is the space before the next statement');
  assert.deepEqual(s.range(3, 9).map((l) => l.number), [3, 4, 5], 'stops at the end of the file');
  assert.equal(s.slice(99, [0, 1]), '');
  assert.equal(s.linesOf(2, null), null);
});

test('a flowchart joins branches, loops, breaks and continues as C++ runs them', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const w = ways(chart);
  for (const way of [
    'every -> int y = g(x); y > 2?',
    'x? -yes-> x = 2',
    'int y = g(x); y > 2? -yes-> x = 1',
    'int y = g(x); y > 2? -no-> x?',
    'x? -no-> x = 3',
    'x = 1 -> for (int i = 0; i < x; ++i)',
    'for (int i = 0; i < x; ++i) -yes-> i == 3?',
    'i == 3? -yes-> for (int i = 0; i < x; ++i)',
    'i == 3? -no-> i == 4?',
    'i == 4? -yes-> int a[3] = {1, 2, 3}',
    'for (int i = 0; i < x; ++i) -no-> int a[3] = {1, 2, 3}',
    'i == 4? -no-> for (int i = 0; i < x; ++i)',
    'for (int v : a) -each-> x += v',
    'x += v -> for (int v : a)',
    'while (x > 0 && x < 9) -no-> x++',
    'x++ -> x < 3?',
    'x < 3? -yes-> x++',
    'x < 3? -no-> switch (x)',
  ])
    assert.ok(w.includes(way), `missing ${way}\n${w.join('\n')}`);
});

test('a switch runs a case on into the next unless it breaks, and a try leads to its handlers', () => {
  const w = ways(Flowchart.build(byName(graph, 'flow::every'), source));
  for (const way of [
    'switch (x) -1, 2-> x = 5',
    'switch (x) -3-> x = 6',
    'x = 6 -> return 0',
    'switch (x) -default-> return 0',
    'x = 5 -> try',
    'return 0 -> end',
    'try -> g(1)',
    'try -throws-> catch (int e)',
    'catch (int e) -> throw',
    'g(1) -> auto twice = [&](int z) { if (z) return 1; return 2; }',
  ])
    assert.ok(w.includes(way), `missing ${way}\n${w.join('\n')}`);
  assert.ok(!w.some((x) => x.startsWith('switch (x) -other->')), 'a switch with a default has no other way');
  assert.ok(!w.some((x) => x.startsWith('throw ->')), 'a throw leads nowhere');
});

test('a flowchart shows a macro as written, and its boxes know their lines', () => {
  const entity = byName(graph, 'flow::checked');
  const chart = Flowchart.build(entity, source);
  const block = chart.nodes.find((n) => n.kind === 'do');
  assert.equal(block.label, 'CHECK(x > 0)\nCHECK(x < 9)');
  const line = source.lines.findIndex((l) => l.includes('CHECK(x > 0)')) + 1;
  assert.deepEqual(block.lines, [line, line + 1]);
  assert.deepEqual(
    chart.nodes.map((n) => n.kind),
    ['start', 'do', 'if', 'return', 'return', 'end'],
  );
});

test('without the source a flowchart still has its shape', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), null);
  const kinds = chart.nodes.map((n) => n.kind);
  assert.equal(kinds.filter((k) => k === 'loop').length, 3);
  assert.ok(chart.nodes.every((n) => n.label !== '' && n.lines === n.lines), 'every box has some text');
  assert.ok(chart.nodes.some((n) => n.label === 'if …'));
});

test('code is split into keywords, types, strings, numbers, comments and preprocessor lines', () => {
  const h = new CodeHighlighter();
  const kinds = (line) => h.line(line).filter((p) => p.kind).map((p) => `${p.kind}:${p.text}`);
  assert.deepEqual(kinds('#include <vector> // the list'), ['preprocessor:#include <vector> ', 'comment:// the list']);
  assert.deepEqual(kinds('static const int n = 0x1F; // "no"'), ['keyword:static', 'keyword:const', 'type:int', 'number:0x1F', 'comment:// "no"']);
  assert.deepEqual(kinds("auto s = u8\"a\\\"b\" + 'c';"), ['keyword:auto', 'string:u8"a\\"b"', "string:'c'"]);
  assert.deepEqual(kinds('x = 1; /* one'), ['number:1', 'comment:/* one']);
  assert.deepEqual(kinds('two */ return x2;'), ['comment:two */', 'keyword:return'], 'a block comment carries over');
  assert.deepEqual(kinds('auto r = R"x(a'), ['keyword:auto', 'string:R"x(a']);
  assert.deepEqual(kinds(')" still)x"; int Lambda;'), ['string:)" still)x"', 'type:int'], 'a raw string carries over');
  assert.equal(h.line('int a;').map((p) => p.text).join(''), 'int a;', 'nothing is lost');
});

test('the source store loads the files once, and only when the site has them', async () => {
  let loads = 0;
  const store = new SourceStore(true, async () => {
    loads += 1;
    return { 'a.cpp': 'int a;\n' };
  });
  assert.equal((await store.file('a.cpp')).lines[0], 'int a;');
  assert.equal(await store.file('b.cpp'), null);
  assert.equal(await store.file('a.cpp'), await store.file('a.cpp'), 'the same text each time');
  assert.equal(loads, 1);
  const none = new SourceStore(false, async () => assert.fail('a site without source loads nothing'));
  assert.equal(await none.file('a.cpp'), null);
  const broken = new SourceStore(true, async () => null);
  assert.equal(await broken.file('a.cpp'), null, 'a script that fails to load gives no source');
});

test('coverage tints the steps, notes half-taken decisions, and dashes only the ways certainly never taken', () => {
  const entity = byName(graph, 'flow::checked');
  const chart = Flowchart.build(entity, source);
  const from = entity.def.line - 1;
  const line = (text) => source.lines.findIndex((l, i) => i >= from && l.includes(text)) + 1;
  const ifLine = line('if (x == 3)');
  const runs = new Map([
    [line('int checked'), 4],
    [line('CHECK(x > 0)'), 4],
    [line('CHECK(x < 9)'), 4],
    [ifLine, 4],
    [line('return 1;'), 0],
    [line('return 0;'), 4],
  ]);
  const cov = FlowCoverage.of(chart, runs, new Map([[ifLine, { total: 2, taken: 1 }]]));
  const id = (kind, n = 0) => chart.nodes.filter((x) => x.kind === kind)[n].id;
  assert.equal(cov.steps.get(id('do')), 'run');
  assert.equal(cov.steps.get(id('return', 0)), 'never');
  assert.equal(cov.steps.get(id('return', 1)), 'run');
  assert.ok(!cov.steps.has('end'), 'the end has no lines of its own');
  assert.deepEqual(cov.branches.get(id('if')), { total: 2, taken: 1 });
  const untaken = chart.edges.filter((e) => cov.untaken.has(e.id)).map((e) => `${e.from}>${e.to}`);
  assert.deepEqual(untaken.sort(), [`${id('if')}>${id('return', 0)}`, `${id('return', 0)}>end`].sort());
  const partly = FlowCoverage.of(chart, new Map([[line('CHECK(x > 0)'), 1], [line('CHECK(x < 9)'), 0]]), new Map());
  assert.equal(partly.steps.get(id('do')), 'partial', 'a block run in part');
});
