import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphLoader } from '../src/model/GraphLoader.js';
import { SourceText } from '../src/model/SourceText.js';
import { SourceStore } from '../src/model/SourceStore.js';
import { Flowchart } from '../src/derive/Flowchart.js';
import { FlowCoverage } from '../src/derive/FlowCoverage.js';
import { FlowFolding } from '../src/derive/FlowFolding.js';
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

/**
 * Whether a way is on a chart's main line.
 *
 * @param {{nodes: object[], edges: object[]}} chart The flowchart.
 * @param {string} way The way, as ways() writes it.
 * @return {boolean} True when it is marked main.
 */
const isMain = (chart, way) => {
  const all = ways(chart);
  const i = all.indexOf(way);
  assert.ok(i >= 0, `missing ${way}\n${all.join('\n')}`);
  return chart.edges[i].main;
};

test('a flowchart joins branches, loops, breaks and continues as C++ runs them', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const w = ways(chart);
  for (const way of [
    'every(x) -> int y = g(x)',
    'int y = g(x) -> y > 2?',
    'x? -yes-> x = 2',
    'y > 2? -yes-> x = 1',
    'y > 2? -no-> x?',
    'x? -no-> x = 3',
    'x = 1 -> for (int i = 0; i < x; ++i)',
    'i == 3? -no-> i == 4?',
    'i == 3? -yes-> next iteration',
    'i == 4? -no-> next iteration',
    'i == 4? -yes-> int a[3] = {1, 2, 3}',
    'for (int i = 0; i < x; ++i) -done-> int a[3] = {1, 2, 3}',
    'x += v -> next iteration',
    'for (int v : a) -done-> while (x > 0 && x < 9)',
    'while (x > 0 && x < 9) -done-> do',
    'x++ -> repeat while x < 3',
    'do -done-> switch (x)',
  ])
    assert.ok(w.includes(way), `missing ${way}\n${w.join('\n')}`);
  const node = (label) => chart.nodes.find((n) => n.label === label);
  const frame = (label) => node(label).parent;
  assert.equal(frame('i == 4?'), node('for (int i = 0; i < x; ++i)').id, 'a loop is a frame titled with its head');
  assert.equal(node('for (int i = 0; i < x; ++i)').kind, 'loop-frame');
  assert.deepEqual(node('for (int i = 0; i < x; ++i)').lines, [16, 16], 'whose lines are the head’s');
  assert.ok(!chart.edges.some((e) => e.to === node('i == 3?').id), 'the body starts at the top of the frame, with no line to it');
  assert.equal(frame('int a[3] = {1, 2, 3}'), null, 'what follows a loop is outside its frame');
  assert.equal(frame('x++'), node('do').id, 'a do-while is a frame titled do');
  assert.equal(frame('repeat while x < 3'), node('do').id, 'which asks at its foot');
  assert.equal(node('repeat while x < 3').kind, 'next');
  const inside = (id, frameId) => {
    for (let n = chart.nodes.find((x) => x.id === id); n; n = chart.nodes.find((x) => x.id === n.parent)) if (n.parent === frameId) return true;
    return false;
  };
  assert.ok(
    !chart.edges.some((e) => chart.nodes.find((n) => n.id === e.to).kind === 'loop-frame' && inside(e.from, e.to)),
    'nothing leads back up to a loop’s head',
  );
  assert.ok(!chart.edges.some((e) => chart.nodes.find((n) => n.id === e.from)?.kind === 'next'), 'nor out of next iteration');
});

test('a loop that never ends by itself is only left by a break, a return or a throw', () => {
  const code = 'void f() {\n    while (true) {\n        if (g()) break;\n    }\n    for (;;) {\n        return;\n    }\n}';
  const at = (text) => {
    const from = code.indexOf(text);
    return [from, from + text.length];
  };
  const f = {
    name: 'f',
    params: [],
    def: { line: 1 },
    flow: [
      { k: 'while', s: at('while (true) '), body: [{ k: 'if', s: at('if (g()) '), body: [{ k: 'break' }] }] },
      { k: 'for', s: at('for (;;) '), body: [{ k: 'return', s: at('return;') }] },
    ],
  };
  const chart = Flowchart.build(f, new SourceText(code));
  const w = ways(chart);
  assert.ok(!w.some((x) => x.includes('-done->')), w.join('\n'));
  assert.ok(w.includes('g()? -yes-> for (;;)'), 'the break leads on');
  assert.ok(!chart.nodes.some((n) => n.kind === 'end'), 'and the second loop only returns');
  assert.equal(chart.nodes.filter((n) => n.kind === 'next').length, 1, 'a body that always leaves has no next iteration');
});

test('the way that carries on is the main line, and an else-if chain is a ladder', () => {
  const every = Flowchart.build(byName(graph, 'flow::every'), source);
  assert.ok(isMain(every, 'y > 2? -no-> x?'), 'the chain goes on down its no ways');
  assert.ok(!isMain(every, 'y > 2? -yes-> x = 1'), 'each yes is a rung to the side');
  assert.ok(isMain(every, 'i == 3? -no-> i == 4?'), 'past a body that continues');
  assert.ok(isMain(every, 'for (int v : a) -done-> while (x > 0 && x < 9)'), 'out of a loop when it is done');
  const checked = Flowchart.build(byName(graph, 'flow::checked'), source);
  assert.ok(isMain(checked, 'x == 3? -no-> return 0'), 'past a guard that returns');
  assert.ok(!isMain(checked, 'x == 3? -yes-> return 1'));
});

test('a switch runs a case on into the next unless it breaks, and a try block is a frame its handlers hang off, each a frame of its own', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const w = ways(chart);
  for (const way of [
    'switch (x) -1, 2-> x = 5',
    'switch (x) -3-> x = 6',
    'x = 6 -> return 0',
    'switch (x) -default-> return 0',
    'x = 5 -> g(1)',
    'try -> catch (int e)',
    'try -> catch (...) ignored',
    'g(1) -> auto twice = [&](int z) { if (z) return 1; return 2; }',
    'catch (...) ignored -> auto twice = [&](int z) { if (z) return 1; return 2; }',
  ])
    assert.ok(w.includes(way), `missing ${way}\n${w.join('\n')}`);
  assert.ok(!w.some((x) => x.startsWith('switch (x) -other->')), 'a switch with a default has no other way');
  const node = (label) => chart.nodes.find((n) => n.label === label);
  assert.equal(node('try').kind, 'try-frame');
  assert.equal(node('g(1)').parent, node('try').id, 'the try block is in the frame');
  const handler = node('catch (int e)');
  assert.equal(handler.kind, 'catch-frame', 'a handler is a frame titled with its catch');
  assert.equal(node('throw').parent, handler.id, 'holding its steps');
  assert.ok(!w.some((x) => x.endsWith('-> throw')), 'the first of which starts the frame');
  const catchLine = source.lines.findIndex((l) => l.includes('catch (int e)')) + 1;
  assert.deepEqual(handler.lines, [catchLine, catchLine], 'whose lines are the catch’s');
  assert.ok(chart.edges.filter((e) => e.to === handler.id).every((e) => e.caught), 'reached by a way marked caught');
  assert.equal(node('catch (...)\nignored').kind, 'catch-frame', 'a handler that does nothing says so, and is left from its frame');
  assert.ok(node('throw').exits, 'a rethrow leaves the function');
  assert.ok(!w.some((x) => x.startsWith('throw ->')), 'and leads nowhere in it');
});

test('every return is a way out, and the end is only drawn when the function can run off it', () => {
  const every = Flowchart.build(byName(graph, 'flow::every'), source);
  assert.ok(!every.nodes.some((n) => n.kind === 'end'), 'every way returns');
  assert.ok(every.nodes.filter((n) => n.kind === 'return').every((n) => n.exits));
  assert.ok(!ways(every).some((x) => x.startsWith('return')), 'nothing follows a return');
  assert.equal(every.nodes[0].label, 'every(x)', 'the start names the parameters');
  const fallsOff = { name: 'f', params: [{ name: '', type: 'int' }], def: { line: 1 }, flow: [{ k: 'do' }] };
  const chart = Flowchart.build(fallsOff, null);
  assert.equal(chart.nodes[0].label, 'f(int)', 'an unnamed parameter is shown by its type');
  assert.deepEqual(ways(chart), ['f(int) -> …', '… -> end']);
  assert.ok(chart.nodes.find((n) => n.kind === 'end').exits);
});

test('a throw leads to the handler that catches its type, or out through the enclosing ones', () => {
  const code = [
    'void f(int x) {',
    '    try {',
    '        try {',
    '            if (x) throw std::invalid_argument("x");',
    '            throw Other{};',
    '        } catch (const std::invalid_argument &e) {',
    '            log(1);',
    '        }',
    '    } catch (...) {',
    '        log(2);',
    '    }',
    '}',
  ].join('\n');
  const at = (text) => {
    const from = code.indexOf(text);
    return [from, from + text.length];
  };
  const inner = {
    k: 'try',
    body: [{ k: 'if', s: at('if (x) '), body: [{ k: 'throw', s: at('throw std::invalid_argument("x");') }] }, { k: 'throw', s: at('throw Other{};') }],
    cases: [{ k: 'catch', s: at('catch (const std::invalid_argument &e) '), body: [{ k: 'do', s: at('log(1);') }] }],
  };
  const f = { name: 'f', params: [{ name: 'x', type: 'int' }], def: { line: 1 }, flow: [{ k: 'try', body: [inner], cases: [{ k: 'catch', s: at('catch (...) '), body: [{ k: 'do', s: at('log(2);') }] }] }] };
  const chart = Flowchart.build(f, new SourceText(code));
  const w = ways(chart);
  assert.ok(w.includes('throw std::invalid_argument("x") -> catch (const std::invalid_argument &e)'), w.join('\n'));
  assert.ok(w.includes('throw Other{} -> catch (...)'), 'one the inner handler does not catch goes to the outer');
  const log = chart.nodes.find((n) => n.label === 'log(1)');
  assert.equal(chart.nodes.find((n) => n.id === log.parent).label, 'catch (const std::invalid_argument &e)', 'a handler’s title is its catch as written');
  assert.ok(chart.nodes.filter((n) => n.kind === 'throw').every((n) => !n.exits), 'both are caught');
  const frames = chart.nodes.filter((n) => n.kind === 'try-frame');
  assert.equal(chart.nodes.filter((n) => n.kind === 'catch-frame').length, 2);
  assert.equal(frames.length, 2);
  assert.equal(frames[1].parent, frames[0].id, 'frames nest');
});

test('labels break long conditions, keep the shape of long statements and mark calls of the function itself', () => {
  const code = [
    'int walk(int node) {',
    '    if (auto ref = lookup(node); ref != nullptr && ref->kind() == Kind::Object && ref->size() > 0) {',
    '        IR ir',
    '        (void)ref;',
    '    }',
    '    // a comment line',
    '    total = compute(node, /* inline */',
    '                    walk(node - 1));',
    '    return walk(node);',
    '}',
  ].join('\n');
  const at = (text) => {
    const from = code.indexOf(text);
    return [from, from + text.length];
  };
  const head = code.split('\n')[1];
  const f = {
    name: 'walk',
    params: [{ name: 'node', type: 'int' }],
    def: { line: 1 },
    flow: [
      { k: 'if', s: at(head.trim()), body: [{ k: 'do', s: at('IR ir\n        (void)ref;') }] },
      { k: 'do', s: at('// a comment line\n    total = compute(node, /* inline */\n                    walk(node - 1));') },
      { k: 'return', s: at('return walk(node);') },
    ],
  };
  const chart = Flowchart.build(f, new SourceText(code));
  const labels = chart.nodes.map((n) => n.label);
  assert.ok(labels.includes('auto ref = lookup(node)'), 'the declaration is a step of its own');
  assert.ok(labels.includes('ref != nullptr\n&& ref->kind() == Kind::Object\n&& ref->size() > 0?'), labels.join(' | '));
  assert.ok(labels.includes(`total = compute(node,\n${' '.repeat(16)}walk(node - 1))${Flowchart.RECURSION}`), labels.join(' | '));
  assert.ok(labels.includes(`return walk(node)${Flowchart.RECURSION}`));
  assert.ok(chart.nodes.find((n) => n.label.startsWith('IR ir')).quiet, 'declaring and discarding is quiet');
  assert.ok(!chart.nodes.find((n) => n.label.startsWith('total')).quiet, 'comments are left out');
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
    ['start', 'do', 'if', 'return', 'return'],
  );
});

test('without the source a flowchart still has its shape', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), null);
  const kinds = chart.nodes.map((n) => n.kind);
  assert.deepEqual(chart.nodes.filter((n) => n.kind === 'loop-frame').map((n) => n.label), ['for', 'range', 'while', 'do']);
  const boxes = chart.nodes.filter((n) => !['loop-frame', 'try-frame', 'catch-frame'].includes(n.kind));
  assert.ok(boxes.every((n) => n.label !== ''), 'every box has some text');
  assert.ok(boxes.every((n) => n.kind === 'start' || n.lines === null), 'and no lines but the start');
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
  assert.deepEqual(cov.branches.get(id('if')), { total: 2, taken: 1 });
  const untaken = chart.edges.filter((e) => cov.untaken.has(e.id)).map((e) => `${e.from}>${e.to}`);
  assert.deepEqual(untaken, [`${id('if')}>${id('return', 0)}`]);
  const partly = FlowCoverage.of(chart, new Map([[line('CHECK(x > 0)'), 1], [line('CHECK(x < 9)'), 0]]), new Map());
  assert.equal(partly.steps.get(id('do')), 'partial', 'a block run in part');
});

test('next iteration is never reached when nothing leading to it ran', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const node = (label) => chart.nodes.find((n) => n.label === label);
  const next = chart.nodes.find((n) => n.kind === 'next');
  const runs = new Map([
    [node('for (int i = 0; i < x; ++i)').lines[0], 3],
    [node('i == 3?').lines[0], 0],
    [node('i == 4?').lines[0], 0],
  ]);
  const cov = FlowCoverage.of(chart, runs, new Map());
  const into = chart.edges.filter((e) => e.to === next.id);
  assert.ok(into.length > 0 && into.every((e) => cov.untaken.has(e.id)), 'the ways to it were never taken');
  assert.ok(!cov.steps.has(next.id), 'and it is not a step to tint');
});

test('a handler never run is red, and the way to it untaken, even when it is empty', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const line = (text) => source.lines.findIndex((l) => l.includes(text)) + 1;
  const ways = chart.edges.filter((e) => e.caught);
  const cov = FlowCoverage.of(chart, new Map([[line('g(1);'), 2], [line('catch (int e)'), 1], [line('catch (...)'), 0]]), new Map());
  assert.deepEqual(ways.map((e) => cov.untaken.has(e.id)), [false, true]);
  assert.deepEqual(ways.map((e) => cov.steps.get(e.to)), ['run', 'never']);
});

test('a collapsed frame is a box that keeps every way in and out, and says what it hides', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const id = (label) => chart.nodes.find((n) => n.label === label).id;
  const loop = id('for (int i = 0; i < x; ++i)');
  const folded = FlowFolding.fold(chart, new Set([loop, id('try'), id('catch (int e)')])).chart;
  const w = ways(folded);
  const box = folded.nodes.find((n) => n.id === loop);
  assert.equal(box.kind, 'folded');
  assert.equal(box.frame, 'loop-frame');
  assert.equal(box.label, 'for (int i = 0; i < x; ++i)\n2 steps', 'it counts the steps it hides, not next iteration');
  assert.ok(!folded.nodes.some((n) => n.label === 'i == 3?'), 'which are gone');
  for (const way of [
    'x = 1 -> for (int i = 0; i < x; ++i) 2 steps',
    'for (int i = 0; i < x; ++i) 2 steps -done-> int a[3] = {1, 2, 3}',
    'for (int i = 0; i < x; ++i) 2 steps -yes-> int a[3] = {1, 2, 3}',
    'x = 5 -> try 1 step',
    'try 1 step -> catch (int e) 1 step · may throw',
    'try 1 step -> auto twice = [&](int z) { if (z) return 1; return 2; }',
  ])
    assert.ok(w.includes(way), `missing ${way}\n${w.join('\n')}`);
  assert.ok(!w.some((x) => x.startsWith('i == ')), 'ways inside it are gone');
  assert.equal(FlowFolding.frames(chart).length, 7, 'every frame can collapse: four loops, a try block and two handlers');
});

test('a frame collapsed inside another goes with it, and a hidden return is noted', () => {
  const code = 'void f() {\n    for (;;) {\n        try {\n            return;\n        } catch (...) {\n        }\n    }\n}';
  const at = (text) => {
    const from = code.indexOf(text);
    return [from, from + text.length];
  };
  const f = {
    name: 'f',
    params: [],
    def: { line: 1 },
    flow: [{ k: 'for', s: at('for (;;) '), body: [{ k: 'try', body: [{ k: 'return', s: at('return;') }], cases: [{ k: 'catch', s: at('catch (...) '), body: [] }] }] }],
  };
  const chart = Flowchart.build(f, new SourceText(code));
  const all = new Set(FlowFolding.frames(chart));
  const folded = FlowFolding.fold(chart, all).chart;
  assert.deepEqual(folded.nodes.map((n) => n.kind), ['start', 'folded'], 'only the outermost shows');
  assert.equal(folded.nodes[1].label, 'for (;;)\n1 step · returns');
  assert.deepEqual(folded.edges.map((e) => `${e.from}>${e.to}`), [`start>${folded.nodes[1].id}`]);
});

test('a collapsed frame is tinted by everything in it, and a way standing for several is untaken only when all were', () => {
  const chart = Flowchart.build(byName(graph, 'flow::every'), source);
  const node = (label) => chart.nodes.find((n) => n.label === label);
  const loop = node('for (int i = 0; i < x; ++i)');
  const runs = new Map([
    [loop.lines[0], 3],
    [node('i == 3?').lines[0], 3],
    [node('i == 4?').lines[0], 0],
    [node('int a[3] = {1, 2, 3}').lines[0], 1],
  ]);
  const full = FlowCoverage.of(chart, runs, new Map());
  const { chart: folded, coverage } = FlowFolding.fold(chart, new Set([loop.id]), full);
  assert.equal(coverage.steps.get(loop.id), 'partial');
  const out = folded.edges.filter((e) => e.from === loop.id && e.to === node('int a[3] = {1, 2, 3}').id);
  assert.deepEqual(out.map((e) => [e.label, coverage.untaken.has(e.id)]), [['done', false], ['yes', true]], 'the break was never taken');
  assert.deepEqual(FlowFolding.fold(chart, new Set(), full).coverage.steps, full.steps, 'with nothing collapsed, nothing changes');
});
