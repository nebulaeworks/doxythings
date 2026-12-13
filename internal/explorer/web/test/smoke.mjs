// Browser smoke test: drives a built explorer site in headless Chromium with
// real mouse events and checks what the user would see.
//
//   node test/smoke.mjs <site-dir> [<screenshot-dir>]
//
// The site must have been written from the fixture graph (testdata/
// fixture.graph.json) with `doxythings explore`. Needs chromium on PATH.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const site = resolve(process.argv[2] ?? '.');
const shots = process.argv[3] ? resolve(process.argv[3]) : null;
if (shots) mkdirSync(shots, { recursive: true });
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn('chromium', ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, '--window-size=1500,950', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tabs;
for (let i = 0; i < 60 && !tabs?.length; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(150); }
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let nextId = 0;
const waiting = new Map();
const problems = [];
ws.onmessage = (e) => {
  const d = JSON.parse(e.data);
  if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') problems.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise((r) => { const id = ++nextId; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (reply.error) throw new Error(`CDP: ${reply.error.message} in ${expression.slice(0, 120)}`);
  const r = reply.result;
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluation failed');
  return r.result.value;
};
const shot = async (name) => { if (shots) writeFileSync(`${shots}/${name}.png`, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')); };
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, buttons: extra.button === 'right' ? 2 : extra.button === 'left' ? 1 : 0, ...extra });
const click = async (x, y, button = 'left', count = 1) => {
  await mouse('mouseMoved', x, y);
  await sleep(200); // the library samples the mouse position, as a person's click is never instant
  await mouse('mousePressed', x, y, { button, clickCount: count });
  await mouse('mouseReleased', x, y, { button, clickCount: count });
};
const settle = async () => { for (let i = 0; i < 40; i++) { await sleep(100); if (!(await evaluate("document.querySelector('.status').textContent")).includes('Laying out')) break; } await sleep(350); };
const status = () => evaluate("document.querySelector('.status').textContent");
const boxes = async () => Number((await status()).match(/(\d+) boxes/)?.[1]);
const cyNodes = () => evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.nodes().map(n => n.id())");
const nodePoint = (label) => evaluate(`(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const n = cy.nodes().filter(x => x.data('label').startsWith(${JSON.stringify(label)})).first(); const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); const p = n.renderedPosition(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
const treeRow = (name) => evaluate(`(() => { const row = [...document.querySelectorAll('#tree .row')].find(r => r.querySelector('.name').textContent === ${JSON.stringify(name)}); row.scrollIntoView({ block: 'nearest' }); const b = row.getBoundingClientRect(); return { x: b.left + 60, y: b.top + b.height / 2 }; })()`);
const rules = () => evaluate("[...document.querySelectorAll('#recipe ol.rules li span:first-child')].map(s => s.textContent)");
const reset = () => evaluate("document.querySelector('#toolbar button.tool.home').click()");
const key = (k, extra = {}) => evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, ...${JSON.stringify(extra)} }))`);
const undo = () => key('z', { ctrlKey: true });
const redo = () => key('z', { ctrlKey: true, shiftKey: true });
const button = (scope, text) => evaluate(`[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(b => b.textContent === ${JSON.stringify(text)}).click()`);
const openMenu = async (name) => {
  const r = await treeRow(name);
  await mouse('mouseMoved', r.x, r.y);
  await mouse('mousePressed', r.x, r.y, { button: 'right', clickCount: 1 });
  await mouse('mouseReleased', r.x, r.y, { button: 'right', clickCount: 1 });
  await sleep(150);
};
const menuItems = () => evaluate("[...document.querySelectorAll('#menu button')].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled }))");
const menuClick = (start) => evaluate(`[...document.querySelectorAll('#menu button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(start)})).click()`);
const escape = async () => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(100); };
const menu = async (name, item) => {
  const r = await treeRow(name);
  await mouse('mouseMoved', r.x, r.y);
  await mouse('mousePressed', r.x, r.y, { button: 'right', clickCount: 1 });
  await mouse('mouseReleased', r.x, r.y, { button: 'right', clickCount: 1 });
  await sleep(150);
  await evaluate(`[...document.querySelectorAll('#menu button')].find(b => b.textContent === ${JSON.stringify(item)}).click()`);
  await settle();
};
let step = 0;
const ok = (msg) => console.log(`ok ${++step} - ${msg}`);

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `file://${site}/index.html` });
  await sleep(1200); await settle();

  assert.ok((await boxes()) >= 1, 'the page draws boxes');
  assert.equal(await evaluate("document.querySelector('#recipe-section').open"), false, 'the Recipe section starts folded');
  assert.ok(!(await evaluate("[...document.querySelectorAll('#sidebar summary')].some((s) => s.textContent === 'Help')")), 'Help is not in the sidebar');
  assert.ok(!(await evaluate("[...document.querySelectorAll('#sidebar button')].some((b) => ['Undo', 'Redo', 'Reset', 'Copy link'].includes(b.textContent))")), 'nor are undo, redo, reset and share');
  assert.equal(await evaluate("document.querySelector('#toolbar button.tool.home').disabled"), true, 'Reset waits until there is something to reset');
  assert.deepEqual(await cyNodes(), ['c:shapes'], 'the default view shows the named namespace only');
  ok('the default view is the namespace level');

  await click(...Object.values(await treeRow('shapes')));
  assert.match(await evaluate("document.querySelector('#entity').textContent"), /Namespace · shapes/);
  await click(...Object.values(await treeRow('Canvas'))); await sleep(150);
  const folds = await evaluate("[...document.querySelectorAll('#entity details.fold')].map((d) => ({ title: d.querySelector('summary').textContent, open: d.open }))");
  assert.ok(folds.length > 0 && folds.every((f) => !f.open && /\(\d+\)$/.test(f.title)), `Uses and Used by fold away, with counts: ${JSON.stringify(folds)}`);
  await evaluate("document.querySelector('#entity details.fold summary').click()"); await sleep(50);
  await evaluate("document.querySelector('#recipe-section summary').click()"); await sleep(250);
  assert.equal(await evaluate("document.querySelector('#entity details.fold').open"), true, 'a part opened by hand stays open while the panel redraws');
  const listFold = (name) => `[...document.querySelectorAll('#entity details.fold')].find((d) => d.querySelector(':scope > summary .fold-title')?.textContent.startsWith(${JSON.stringify(name)}))`;
  const groupsOf = (name) => evaluate(`[...(${listFold(name)}?.querySelectorAll('.group > details > summary') ?? [])].map((s) => s.textContent)`);
  const groupBy = (name, how) => evaluate(`${listFold(name)}.querySelector(':scope > summary [data-choice=${how}]').click()`);
  const usedByCount = async () => Number((await evaluate(`${listFold('Used by')}.querySelector(':scope > summary').textContent`)).match(/\((\d+)\)$/)[1]);
  const allToggle = (name) => `${listFold(name)}.querySelector(':scope > summary .all-relations button')`;
  assert.equal(await evaluate(`${allToggle('Uses')}.getAttribute('aria-checked')`), 'true', 'every relation is listed at first, by a toggle on the heading line');
  const ends = await evaluate(`(() => { const s = ${listFold('Uses')}.querySelector(':scope > summary'); const c = s.querySelector('.list-controls').getBoundingClientRect(); return { gap: s.getBoundingClientRect().right - c.right, title: s.querySelector('.fold-title').getBoundingClientRect().right, start: c.left }; })()`);
  assert.ok(ends.gap < 4 && ends.start - ends.title > 20, `the toggle and grouping switch sit at the right end of the line: ${JSON.stringify(ends)}`);
  assert.ok((await evaluate("document.querySelectorAll('#entity li.filtered').length")) > 0, 'those the filters hide are faint');
  assert.match(await evaluate("document.querySelector('#entity .filtered-note')?.textContent ?? ''"), /^Faint: .*uses type off/, 'and a note says why');
  const usedByAll = await usedByCount();
  const usesOpen = await evaluate(`${listFold('Uses')}.open`);
  await evaluate(`${allToggle('Uses')}.click()`); await sleep(100);
  assert.equal(await evaluate(`${listFold('Uses')}.open`), usesOpen, 'the toggle does not fold the list');
  assert.equal(await evaluate(`${allToggle('Used by')}.getAttribute('aria-checked')`), 'false', 'both lists share it');
  assert.equal(await evaluate("document.querySelectorAll('#entity li.filtered').length"), 0, 'off, the lists follow the filters');
  assert.ok((await usedByCount()) <= usedByAll);
  assert.equal(await evaluate("localStorage.getItem('doxythings.relations-scope')"), 'filtered', 'the choice is remembered');
  await evaluate(`${allToggle('Uses')}.click()`); await sleep(100);
  const kindsPerEntry = await evaluate("[...document.querySelectorAll('#entity details.fold')].filter((d) => /^(Uses|Used by)/.test(d.querySelector('summary').textContent)).flatMap((d) => [...d.querySelectorAll('li .muted')].map((m) => m.textContent.split('×')[0].split(',').length))");
  assert.equal(await evaluate(`${listFold('Uses')}.querySelectorAll(':scope > summary .icon-switch:not(.all-relations)').length`), 1, 'Uses has its own switch on its heading line');
  assert.equal(await evaluate(`${listFold('Used by')}.querySelectorAll(':scope > summary .icon-switch:not(.all-relations)').length`), 1, 'and so does Used by');
  const openBefore = await evaluate(`${listFold('Uses')}.open`);
  await groupBy('Uses', 'relation'); await sleep(100);
  assert.equal(await evaluate(`${listFold('Uses')}.open`), openBefore, 'clicking the switch does not fold the list');
  assert.equal((await groupsOf('Used by')).length, 0, 'the other list keeps its own grouping');
  await groupBy('Used by', 'relation'); await sleep(100);
  const byKind = [...(await groupsOf('Uses')), ...(await groupsOf('Used by'))];
  const inGroups = byKind.reduce((sum, t) => sum + Number(t.match(/\((\d+)\)$/)[1]), 0);
  assert.ok(kindsPerEntry.some((n) => n > 1), 'an entry has several kinds');
  assert.equal(inGroups, kindsPerEntry.reduce((a, b) => a + b, 0), 'and appears once in each of its kinds');
  const usedByHeads = await groupsOf('Used by');
  assert.ok(usedByHeads.length > 0 && usedByHeads.every((t) => / by \(\d+\)$/.test(t)), `Used by reads backwards, such as called by: ${usedByHeads}`);
  assert.ok((await groupsOf('Uses')).every((t) => !/ by \(/.test(t)), 'Uses reads forwards');
  assert.ok(await evaluate("document.querySelector('#entity .group .swatch.rel') !== null"), 'each kind shows its line');
  await groupBy('Uses', 'namespace'); await sleep(100);
  assert.ok((await groupsOf('Uses')).some((t) => /^shapes \(\d+\)$/.test(t)), `grouped by namespace: ${await groupsOf('Uses')}`);
  assert.equal(await evaluate("localStorage.getItem('doxythings.grouping.uses')"), 'namespace', 'each list remembers its grouping');
  assert.equal(await evaluate("localStorage.getItem('doxythings.grouping.usedby')"), 'relation');
  await groupBy('Uses', 'flat'); await sleep(100);
  await groupBy('Used by', 'flat'); await sleep(100);
  assert.equal((await groupsOf('Uses')).length + (await groupsOf('Used by')).length, 0, 'and the flat lists come back');
  // following a link is a step Back takes back
  const selectedTitle = () => evaluate("document.querySelector('#entity h3')?.textContent ?? ''");
  const fromTitle = await selectedTitle();
  await evaluate(`[...${listFold('Uses')}.querySelectorAll('a')].find((a) => a.textContent === 'shapes::Shape').click()`); await settle();
  assert.match(await selectedTitle(), /^Shape/, 'a Uses link goes to the entity');
  await evaluate('history.back()'); await settle();
  assert.equal(await selectedTitle(), fromTitle, 'Back returns to where the link was followed from');
  await evaluate('history.forward()'); await settle();
  assert.match(await selectedTitle(), /^Shape/, 'and Forward follows it again');
  await reset(); await settle();
  await click(...Object.values(await treeRow('Canvas'))); await sleep(150);
  await evaluate("document.querySelector('#recipe-section summary').click()"); await sleep(50);
  await click(...Object.values(await treeRow('render'))); await sleep(150);
  const panel = await evaluate("(() => { const e = document.querySelector('#entity'); return { title: e.querySelector('h3').textContent, facts: e.querySelector('dl.facts')?.textContent ?? '', code: e.querySelector('pre.doc-code')?.textContent ?? '', note: e.querySelector('.doc-note')?.textContent ?? '', brief: e.querySelector('.brief')?.textContent ?? '' }; })()");
  assert.match(panel.brief, /^Draws a canvas/, `the brief comes from the comment: ${JSON.stringify(panel)}`);
  assert.match(panel.facts, /Namespace\s*shapes/, 'the namespace it lives in');
  assert.match(panel.facts, /Parameters\s*Canvas & canvasin,outThe canvas to draw on\.\s*Label labelThe caption, copied\./, `each parameter with its type, direction and description: ${panel.facts}`);
  assert.match(panel.facts, /Returns\s*doubleThe total area/, 'the return type and what it means');
  assert.match(panel.facts, /Throws\s*std::bad_allocWhen the circle cannot be made/);
  assert.equal(panel.note, '', 'the notes wait behind …more');
  assert.ok(await evaluate("document.querySelector('#entity .brief .impl-chip')?.textContent === 'has implementation notes'"), 'and the brief says there are implementation notes');
  assert.equal(panel.code, '', 'as does the rest of the description');
  await evaluate("[...document.querySelectorAll('#entity .link-button')].find((b) => b.textContent === '…more').click()"); await sleep(100);
  const more = await evaluate("(() => { const e = document.querySelector('#entity'); return { code: e.querySelector('pre.doc-code')?.textContent ?? '', note: e.querySelector('.doc-note')?.textContent ?? '', internal: e.querySelector('.doc-internal')?.textContent ?? '', less: [...e.querySelectorAll('.link-button')].some((b) => b.textContent === 'less') }; })()");
  assert.match(more.code, /render\(canvas, Label\{"x"\}\)/, '…more shows code blocks as code');
  assert.match(more.note, /^Note: Counts every call in counter/);
  assert.match(more.internal, /^Implementation notes.*caching it would save an allocation/, 'and the implementation notes');
  assert.ok(more.less, 'with less to fold it again');
  await evaluate("[...document.querySelectorAll('#entity .link-button')].find((b) => b.textContent === 'less').click()"); await sleep(100);
  assert.equal(await evaluate("document.querySelector('#entity .doc-internal')"), null, 'less folds it');
  await click(...Object.values(await treeRow('shapes'))); await sleep(150);
  ok('clicking a tree row selects it and describes it, with its documentation');

  const canvasRow = await treeRow('Canvas');
  await mouse('mouseMoved', canvasRow.x, canvasRow.y);
  await mouse('mousePressed', canvasRow.x, canvasRow.y, { button: 'right', clickCount: 1 });
  await mouse('mouseReleased', canvasRow.x, canvasRow.y, { button: 'right', clickCount: 1 });
  await sleep(150);
  const items = await evaluate("[...document.querySelectorAll('#menu button')].map(b => b.textContent)");
  assert.ok(['Select', 'Expand', 'Expand all levels', 'Collapse', 'Exclude', 'Focus on this'].every((i) => items.includes(i)), `menu items: ${items}`);
  ok('right-clicking an entity opens its menu');

  const before = await boxes();
  await evaluate("[...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Expand').click()");
  await settle();
  assert.deepEqual(await rules(), ['expand qname shapes, depth 1', 'expand qname shapes::Canvas, depth 1'], 'expanding an entity that is not shown reveals it first');
  assert.ok((await boxes()) > before, 'expanding shows more boxes');
  assert.match(await evaluate('location.hash'), /^#r=/, 'the recipe is in the URL');
  assert.equal(await evaluate("document.querySelector('#recipe-summary').textContent"), 'Recipe (2)', 'the Recipe title counts its steps');
  await shot('expanded');
  ok('Expand from the menu adds a rule, draws more, and updates the URL');

  const url = await evaluate('location.href');
  await undo(); await settle();
  assert.deepEqual(await rules(), []);
  assert.equal(await evaluate('location.hash'), '');
  await redo(); await settle();
  assert.equal((await rules()).length, 2);
  ok('undo and redo step through the recipe');

  const navigate = async (js) => { await evaluate(js); await sleep(500); await settle(); };
  await navigate('history.back()');
  assert.equal((await rules()).length, 0, 'the browser’s Back button undoes');
  assert.equal(await evaluate('location.hash'), '', 'and the address is plain again');
  await navigate('history.forward()');
  assert.equal((await rules()).length, 2, 'Forward redoes');
  await undo(); await settle(); await sleep(400);
  assert.equal((await rules()).length, 0, 'Ctrl+Z still works');
  await navigate('history.forward()');
  assert.equal((await rules()).length, 2, 'and the browser follows it: Forward redoes');
  await undo(); await settle(); await sleep(400);
  await redo(); await settle(); await sleep(400);
  assert.equal((await rules()).length, 2, 'Ctrl+Z then Ctrl+Shift+Z returns');
  await navigate('history.back()');
  assert.equal((await rules()).length, 0, 'and Back still undoes after that');
  await navigate('history.forward()');
  ok('browser Back and Forward are undo and redo');

  const p = await nodePoint('Circle');
  assert.ok(p.x > 0 && p.y > 0 && p.x < 1500 && p.y < 950, `the box is on screen, at ${JSON.stringify(p)}`);
  await click(p.x, p.y);
  await sleep(200);
  assert.match(await evaluate("document.querySelector('#entity').textContent"), /Class · shapes::Circle/);
  assert.ok(!(await evaluate("document.querySelector('#entity').textContent")).includes('null'), 'no stray null text');
  ok('clicking a box on the canvas selects the entity');

  const lit = () => evaluate("(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; return { edges: cy.edges('.lit').map((e) => e.id()), nodes: cy.nodes('.lit').map((n) => n.data('label')), faded: cy.elements('.faded').length, total: cy.elements().length }; })()");
  const ctrlClick = async (pt) => {
    await mouse('mouseMoved', pt.x, pt.y); await sleep(200);
    await mouse('mousePressed', pt.x, pt.y, { button: 'left', clickCount: 1, modifiers: 2 });
    await mouse('mouseReleased', pt.x, pt.y, { button: 'left', clickCount: 1, modifiers: 2 });
    await sleep(350);
  };
  const one = await lit();
  assert.ok(one.edges.length >= 3, `one selected box lights all its lines: ${JSON.stringify(one)}`);
  assert.ok(one.faded > 0 && one.faded < one.total, 'and fades the rest');
  const demoPoint = await nodePoint('demo');
  await ctrlClick(demoPoint);
  const two = await lit();
  assert.equal(two.edges.length, 1, `two boxes joined directly light only the line between them: ${JSON.stringify(two)}`);
  const shapePoint = await nodePoint('Shape');
  await ctrlClick(shapePoint);
  const three = await lit();
  assert.ok(three.edges.length >= 2, 'three boxes light what connects them, through other boxes if need be');
  assert.match(await evaluate("document.querySelector('#entity').textContent"), /Connections[\s\S]*joined/);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(250);
  assert.equal((await lit()).faded, 0, 'clearing the selection puts everything back');
  await click(p.x, p.y); await sleep(250);
  ok('selecting lights up a box’s lines, or what connects several boxes');

  await click(p.x, p.y, 'left', 1); await click(p.x, p.y, 'left', 2); await settle();
  assert.ok((await rules()).some((r) => r.startsWith('collapse') || r.startsWith('expand') || r.startsWith('focus')), 'a double click drills');
  await reset(); await settle();
  const top = async () => { const q = await nodePoint('shapes'); const h = await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.nodes().filter(n => n.data('label').startsWith('shapes')).first().renderedHeight()"); return { x: q.x, y: q.y - h / 2 + 8 }; };
  let t = await top();
  await click(t.x, t.y, 'left', 1); await click(t.x, t.y, 'left', 2); await settle();
  const opened = await boxes();
  assert.ok(opened > 1, 'a double click opens a namespace');
  t = await top();
  await click(t.x, t.y, 'left', 1); await click(t.x, t.y, 'left', 2); await settle();
  assert.equal(await boxes(), 1, 'and another closes it again, though its classes still hide their members');
  ok('double-clicking a box drills into it');

  await reset(); await settle();
  const search = (text) => evaluate(`(() => { const q = document.querySelector('#toolbar input[type=search]'); q.focus(); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const results = () => evaluate("[...document.querySelectorAll('.search-results li')].map(li => li.textContent)");
  const searchKey = (key) => evaluate(`document.querySelector('#toolbar input[type=search]').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
  await search('Circle');
  const listed = await results();
  assert.ok(listed.length > 1 && listed[0].includes('shapes::Circle'), `a name shared with members lists the type first: ${listed}`);
  await search('zzznothing');
  assert.deepEqual(await results(), ['No entity matches "zzznothing"'], 'a miss says so');
  await search('shapes::Canvas::total');
  await searchKey('Enter');
  await settle();
  assert.ok((await rules()).length > 0, 'searching reveals the entity by adding rules');
  assert.match(await evaluate("document.querySelector('#entity').textContent"), /total/);
  assert.equal(await evaluate("document.querySelector('#toolbar input[type=search]').value"), '', 'the box is cleared');
  ok('search lists matches, reports a miss, and Enter reveals and selects');

  await reset(); await settle();
  await evaluate("document.activeElement.blur()");
  await click(...Object.values(await treeRow('shapes')));
  await evaluate("document.activeElement.blur()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(150);
  assert.match(await evaluate("document.querySelector('#entity').textContent"), /Select a box or a line/, 'Escape clears the selection');
  assert.equal(await evaluate("document.querySelector('#selected-section').open"), false, 'and the empty Selected section folds away');
  assert.equal(await evaluate("document.querySelector('#excluded-section').open"), false, 'as does Excluded while nothing is excluded');
  await menu('shapes', 'Expand'); await settle();
  assert.equal((await rules()).length, 1);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await settle();
  assert.equal((await rules()).length, 0, 'Ctrl+Z undoes');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 10 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 10 });
  await settle();
  assert.equal((await rules()).length, 1, 'Ctrl+Shift+Z redoes');
  ok('keyboard shortcuts: Escape, undo and redo');

  await reset(); await settle();
  await undo(); await settle();
  await send('Page.navigate', { url });
  await sleep(1200); await settle();
  assert.deepEqual(await rules(), ['expand qname shapes, depth 1', 'expand qname shapes::Canvas, depth 1'], 'a shared link restores the recipe');
  ok('a link with the recipe in it reproduces the view');
  await shot('final');

  await sleep(500); // let Cytoscape draw, so the edge's route is known
  const edgePoint = await evaluate(`(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const e = cy.edges().filter(x => x.data('kind') === 'inherits').first(); const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); const pts = [e.sourceEndpoint(), ...(e.segmentPoints() || []), e.targetEndpoint()]; let best = null, len = -1; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y); if (l > len) { len = l; best = { x: (pts[i].x + pts[i-1].x) / 2, y: (pts[i].y + pts[i-1].y) / 2 }; } } const z = cy.zoom(), p = cy.pan(); return { x: r.left + best.x * z + p.x, y: r.top + best.y * z + p.y }; })()`);
  await click(edgePoint.x, edgePoint.y); await sleep(250);
  const edgeText = await evaluate("document.querySelector('#entity .edge-info')?.textContent ?? ''");
  assert.match(edgeText, /Inherits|inherits/i, `clicking a line describes it: ${edgeText}`);
  assert.ok(/shapes::Circle/.test(edgeText) && /shapes::Shape/.test(edgeText), 'and names both ends');
  ok('clicking a line explains the relation');

  assert.equal(await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.nodes().some(n => n.grabbable())"), false, 'boxes cannot be dragged out of the layout');
  ok('boxes are not draggable');

  await key('?'); await sleep(100);
  assert.equal(await evaluate("document.querySelector('#help').open"), true, '? opens the help');
  const legend = await evaluate("document.querySelector('#legend').textContent");
  assert.match(legend, /not shown yet/);
  await evaluate("document.querySelector('#help form button').click()"); await sleep(100);
  assert.equal(await evaluate("document.querySelector('#help').open"), false, 'and Close closes it');
  await evaluate("document.querySelector('#toolbar button.tool.help').click()"); await sleep(100);
  assert.equal(await evaluate("document.querySelector('#help').open"), true, 'as does the toolbar’s help button');
  await evaluate("document.querySelector('#help').close()");
  ok('the help explains the marks');

  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(100);
  assert.equal(await evaluate("document.querySelector('#filter-ribbon').classList.contains('open')"), true, 'the filter button opens the filter ribbon');
  assert.equal(await evaluate("localStorage.getItem('doxythings.ribbon')"), 'open', 'which is remembered');
  const callsTip = await evaluate("[...document.querySelectorAll('#filters label')].find((l) => l.textContent.trim() === 'calls').title");
  assert.match(callsTip, /calls the function/, `hovering a relation says what it means: ${callsTip}`);
  assert.equal(await evaluate("document.querySelector('#toolbar button.tool.filter').classList.contains('changed')"), false, 'the button is plain while the filters are at their defaults');
  const filterSteps = await rules();

  assert.ok(!(await cyNodes()).some((id) => id.includes('generatedOne')), 'generated entities are hidden by default');
  await evaluate("[...document.querySelectorAll('#filters label')].find(l => l.textContent.includes('Generated entities')).querySelector('input').click()");
  await settle();
  assert.ok((await cyNodes()).some((id) => id.includes('generatedOne')), 'and appear when asked for');
  assert.equal(await evaluate("document.querySelector('#toolbar button.tool.filter').classList.contains('changed')"), true, 'the filter button is marked while a filter is changed');
  assert.deepEqual(await rules(), filterSteps, 'a filter is not a step of the recipe');
  await escape();
  assert.equal(await evaluate("document.querySelector('#filter-ribbon').classList.contains('open')"), true, 'the ribbon stays open until its button is pressed');
  await evaluate("[...document.querySelectorAll('#filters button')].find(b => b.textContent === 'Defaults').click()");
  await settle();
  assert.ok(!(await cyNodes()).some((id) => id.includes('generatedOne')), 'Defaults puts the filters back');
  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(400);
  assert.equal(await evaluate("document.querySelector('#filter-ribbon').classList.contains('open')"), false, 'pressing it again shuts the ribbon');
  assert.equal(await evaluate("document.querySelector('#filter-ribbon').inert"), true, 'and its controls cannot be reached while shut');
  assert.equal(await evaluate("document.querySelector('#filter-ribbon').getBoundingClientRect().height"), 0, 'nor seen');
  ok('the filters live in a ribbon under the toolbar, explain the lines and are not recipe steps');

  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /^Excluded$/, 'the list says nothing is excluded at first');
  await menu('shapes', 'Exclude'); await settle();
  assert.equal(await evaluate("document.querySelector('.notice').hidden"), false, 'excluding everything explains the empty canvas');
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(1\)/);
  assert.match(await evaluate("document.querySelector('#excluded').textContent"), /shapes/);
  assert.equal(await evaluate("document.querySelector('#excluded-section').open"), false, 'the list stays folded; its title gives the count');
  assert.equal(await evaluate("document.querySelector('#sidebar .panes > details').id"), 'excluded-section', 'and sits under Entities');
  await evaluate("[...document.querySelectorAll('#excluded button')].find(b => b.textContent === 'Include').click()"); await settle();
  assert.ok((await boxes()) > 1, 'Include brings the excluded entity back, as it was');
  assert.equal(await evaluate("document.querySelector('#excluded-summary').textContent"), 'Excluded');
  await menu('shapes', 'Exclude'); await settle();
  await reset(); await settle();
  await menu('shapes', 'Expand'); await menu('Canvas', 'Exclude');
  await menu('Circle', 'Exclude');
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(2\)/);
  await evaluate("[...document.querySelectorAll('#excluded button')].find(b => b.textContent === 'Include all').click()"); await settle();
  assert.equal(await evaluate("document.querySelector('#excluded-summary').textContent"), 'Excluded', 'Include all clears the list');
  await undo(); await settle();
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(2\)/, 'in one undo step');
  await reset(); await settle();
  await menu('shapes', 'Exclude'); await settle();
  await evaluate("[...document.querySelectorAll('.notice button')].find(b => b.textContent === 'Reset').click()"); await settle();
  assert.equal(await evaluate("document.querySelector('.notice').hidden"), true);
  ok('an empty view says why, and Reset recovers');

  const width = () => evaluate("document.querySelector('#canvas > .surface').getBoundingClientRect().width");
  const full = await width();
  await evaluate("document.querySelector('.toolbar button').click()"); await sleep(400);
  assert.ok((await width()) > full + 200, `hiding the sidebar gives the canvas the room: ${full} -> ${await width()}`);
  assert.equal(await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.width() > 1000"), true, 'and the drawing is resized to match');
  await evaluate("document.querySelector('.toolbar button').click()"); await sleep(400);
  assert.equal(Math.round(await width()), Math.round(full));
  const sidebarWidth = () => evaluate("document.querySelector('#sidebar').getBoundingClientRect().width");
  const handle = await evaluate("(() => { const r = document.querySelector('#splitter').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200 }; })()");
  const narrowCanvas = await width();
  await mouse('mouseMoved', handle.x, handle.y);
  await mouse('mousePressed', handle.x, handle.y, { button: 'left', clickCount: 1 });
  for (let i = 1; i <= 5; i++) await mouse('mouseMoved', handle.x + i * 30, handle.y, { button: 'left' });
  await mouse('mouseReleased', handle.x + 150, handle.y, { button: 'left', clickCount: 1 });
  await sleep(300);
  assert.ok(Math.abs((await sidebarWidth()) - (handle.x + 150)) < 10, `dragging the handle sizes the sidebar: ${await sidebarWidth()}`);
  assert.ok((await width()) < narrowCanvas - 100, 'and the picture gives way');
  assert.equal(await evaluate("localStorage.getItem('doxythings.sidebar')"), String(Math.round(await sidebarWidth())), 'the width is remembered');
  await evaluate("document.querySelector('#splitter').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"); await sleep(300);
  assert.equal(Math.round(await sidebarWidth()), 340, 'a double click puts it back');
  ok('hiding and showing the sidebar resizes the canvas, and the handle sizes the sidebar');

  // the entity list fits what is open in it, up to a limit its handle sets
  const treeBox = () => evaluate("(() => { const t = document.querySelector('#tree'); return { height: t.getBoundingClientRect().height, content: t.scrollHeight, limit: document.querySelector('#sidebar').getBoundingClientRect().height * 0.38 }; })()");
  const toggleRow = (name) => evaluate(`(() => { const row = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)}); row?.querySelector('.arrow:not(.spacer)')?.click(); })()`);
  const rowOpen = (name) => evaluate(`[...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)})?.closest('[aria-expanded]')?.getAttribute('aria-expanded')`);
  if ((await rowOpen('shapes')) === 'true') await toggleRow('shapes');
  await sleep(100);
  const fewRows = await treeBox();
  assert.ok(Math.abs(fewRows.height - fewRows.content) < 2 && fewRows.height < fewRows.limit, `with little open the list shrinks to fit: ${JSON.stringify(fewRows)}`);
  await toggleRow('shapes');
  assert.ok(await evaluate("(document.querySelector('#tree [data-id=\"c:shapes\"]').parentElement.querySelector(':scope > ul')?.getAnimations().length ?? 0) > 0"), 'opening a row slides its children in');
  await sleep(400);
  for (const name of ['Canvas', 'Circle', 'Label', 'Shape', '(anonymous)']) if ((await rowOpen(name)) !== 'true') await toggleRow(name);
  await sleep(200);
  const manyRows = await treeBox();
  assert.ok(manyRows.height > fewRows.height, 'it grows as more opens');
  assert.ok(manyRows.height <= manyRows.limit + 2, `but no taller than the default limit: ${JSON.stringify(manyRows)}`);
  const th = await evaluate("(() => { const r = document.querySelector('#tree-splitter').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })()");
  await mouse('mouseMoved', th.x, th.y);
  await mouse('mousePressed', th.x, th.y, { button: 'left', clickCount: 1 });
  for (let i = 1; i <= 4; i++) await mouse('mouseMoved', th.x, th.y - i * 15, { button: 'left' });
  await mouse('mouseReleased', th.x, th.y - 60, { button: 'left', clickCount: 1 });
  await sleep(200);
  assert.ok((await treeBox()).height < manyRows.height - 40, 'dragging its handle up lowers the limit');
  assert.ok(await evaluate("localStorage.getItem('doxythings.tree') !== null"), 'which is remembered');
  await evaluate("document.querySelector('#tree-splitter').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"); await sleep(100);
  await evaluate("document.querySelector('#tree-section summary').click()"); await sleep(400);
  assert.equal(await evaluate("document.querySelector('#tree-section').open"), false, 'the entity list folds away');
  assert.match(await evaluate("getComputedStyle(document.querySelector('#tree-section'), '::details-content').transitionDuration"), /0\.25s/, 'sections slide open and shut');
  await evaluate("document.querySelector('#tree-section summary').click()"); await sleep(400);
  ok('the entity list fits what is open, can be resized and folded, and sections animate');


  // eyes, per-entity overrides and member visibility
  await menu('shapes', 'Expand'); await menu('Canvas', 'Expand');
  const eye = (name) => evaluate(`(() => { const row = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)}); const b = row.querySelector('.eye'); return { title: b.title, disabled: b.disabled }; })()`);
  const clickEye = (name) => evaluate(`[...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)}).querySelector('.eye').click()`);
  const labels = () => evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.nodes().map((n) => n.data('label'))");
  assert.match((await eye('total')).title, /^Shown/, 'a drawn entity has an open eye');
  await clickEye('Canvas'); await settle();
  assert.match((await eye('Canvas')).title, /^Excluded/, 'excluding shows a crossed eye');
  const innerEye = await eye('total');
  assert.ok(innerEye.disabled && /contains it is excluded/.test(innerEye.title), 'what is inside it says why it is hidden');
  assert.ok(!(await labels()).includes('total'));
  await clickEye('Canvas'); await settle();
  assert.match((await eye('Canvas')).title, /^Shown/);
  assert.ok((await labels()).includes('total'), 'clicking the crossed eye includes it again');
  ok('the eye in the entity list excludes and includes');

  const edgesNow = () => evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.edges().length");
  await click(...Object.values(await treeRow('Canvas'))); await sleep(200);
  const withCalls = await edgesNow();
  await openMenu('Canvas'); await menuClick('Relations here'); await sleep(100);
  await menuClick('✓ calls'); await settle();
  assert.ok((await rules()).some((r) => /^relations qname shapes::Canvas, hide calls/.test(r)), `rules: ${await rules()}`);
  assert.ok((await edgesNow()) < withCalls, 'hiding calls for Canvas draws fewer lines');
  assert.equal(await evaluate("[...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === 'Canvas').querySelectorAll('.override').length"), 1, 'and the entity list marks it');
  await menuClick('Back to inherited'); await settle(); await escape();
  assert.equal(await edgesNow(), withCalls, 'going back to global restores the lines');
  assert.equal(await evaluate("document.querySelectorAll('#tree .override').length"), 0, 'and the mark goes');
  ok('relation kinds can be overridden for one entity, and the list shows it');

  assert.ok((await labels()).includes('shapes_'), 'a private field is drawn at first');
  await evaluate("[...document.querySelectorAll('#filters label')].find((l) => l.textContent.trim() === 'private').querySelector('input').click()");
  await settle();
  assert.ok(!(await labels()).includes('shapes_'), 'turning private off hides private members');
  await openMenu('Canvas'); await menuClick('Members shown here'); await sleep(100);
  await menuClick('private'); await settle(); await escape();
  assert.ok((await labels()).includes('shapes_'), 'but one entity can show its own');
  assert.equal(await evaluate("document.querySelectorAll('#tree .override').length"), 1);
  ok('member access levels can be hidden globally and per entity');
  // the same overrides from the right-click menu
  await reset(); await settle();
  await menu('shapes', 'Expand'); await menu('Canvas', 'Expand');
  await openMenu('Canvas');
  assert.ok((await menuItems()).some((i) => i.text.startsWith('Relations here')), 'the menu has the relations group');
  assert.ok((await menuItems()).some((i) => i.text.startsWith('Members shown here')), 'and the members group');
  assert.ok(!(await menuItems()).some((i) => /^✓\s*calls/.test(i.text)), 'it starts closed');
  await menuClick('Relations here'); await sleep(100);
  assert.ok((await menuItems()).some((i) => /^✓\s*calls/.test(i.text)), 'opening it lists the kinds, with a tick on those that count');
  await menuClick('✓ calls'); await settle();
  assert.equal(await evaluate("document.querySelector('#menu').hidden"), false, 'ticking keeps the menu open');
  await menuClick('✓ inherits'); await settle();
  assert.ok((await rules()).some((r) => /^relations qname shapes::Canvas, hide calls\+inherits/.test(r)), `several kinds in one go: ${await rules()}`);
  await menuClick('inherits'); await settle(); await escape();
  assert.ok((await rules()).some((r) => /^relations qname shapes::Canvas, hide calls$/.test(r)), `rules: ${await rules()}`);
  await openMenu('Canvas'); await menuClick('Relations here'); await sleep(100);
  assert.ok((await menuItems()).some((i) => /^\s*calls$/.test(i.text) || /^calls$/.test(i.text.replace(/^[✓\s]+/, '')) && !i.text.includes('✓')), 'the tick is gone once calls is hidden here');
  const back = (await menuItems()).find((i) => i.text === 'Back to inherited');
  assert.ok(back && !back.disabled, 'and it can be reset');
  await menuClick('Back to inherited'); await settle();
  assert.deepEqual(await rules(), ['expand qname shapes, depth 1', 'expand qname shapes::Canvas, depth 1'], 'resetting removes the override');
  await openMenu('Canvas'); await menuClick('Members shown here'); await sleep(100);
  await menuClick('✓ private'); await settle();
  assert.ok((await rules()).some((r) => /^access qname shapes::Canvas, hide private/.test(r)));
  assert.ok(!(await labels()).includes('shapes_'), 'hiding private members from the menu hides them');
  await clickEye('Canvas'); await settle();
  await openMenu('Canvas');
  assert.ok((await menuItems()).some((i) => i.text === 'Include'), 'an excluded entity offers Include');
  await menuClick('Include'); await settle();
  await reset(); await settle();
  ok('the right-click menu has the per-entity toggles, and Include');

  // submenus open on hover after a moment, and long menus scroll
  await openMenu('shapes');
  const focusAt = await evaluate("(() => { const b = [...document.querySelectorAll('#menu button')].find((x) => x.textContent.startsWith('Relations here')); const r = b.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()");
  await mouse('mouseMoved', focusAt.x, focusAt.y);
  await sleep(200);
  assert.equal(await evaluate("document.querySelectorAll('#menu .submenu').length"), 0, 'not straight away');
  await sleep(500);
  assert.equal(await evaluate("document.querySelectorAll('#menu .submenu').length"), 1, 'but after resting on the item');
  assert.ok((await menuItems()).some((i) => i.text.endsWith('calls')), 'the submenu lists the relation kinds');
  await escape();
  await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 260, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  await openMenu('shapes');
  const fit = await evaluate("(() => { const m = document.querySelector('#menu .menu'); const r = m.getBoundingClientRect(); return { bottom: r.bottom, height: innerHeight, scrolls: m.scrollHeight > m.clientHeight, overflow: getComputedStyle(m).overflowY }; })()");
  assert.ok(fit.bottom <= fit.height && fit.scrolls && fit.overflow === 'auto', `a menu taller than the window stays inside it and scrolls: ${JSON.stringify(fit)}`);
  await escape();
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(200);
  // a menu on one of several selected entities acts on all of them
  await menu('shapes', 'Expand'); await settle();
  await click(...Object.values(await treeRow('Canvas'))); await sleep(150);
  const circleRow = await treeRow('Circle');
  await mouse('mouseMoved', circleRow.x, circleRow.y);
  await mouse('mousePressed', circleRow.x, circleRow.y, { button: 'left', clickCount: 1, modifiers: 2 });
  await mouse('mouseReleased', circleRow.x, circleRow.y, { button: 'left', clickCount: 1, modifiers: 2 });
  await sleep(200);
  assert.doesNotMatch(await evaluate("document.querySelector('#entity').textContent"), /Expand|Collapse/, 'the panel has no action buttons');
  await openMenu('Canvas');
  assert.ok(await evaluate("document.querySelector('#menu .menu-heading')?.textContent === '2 selected'"), 'the menu says it acts on the selection');
  await menuClick('Exclude'); await settle();
  const excluded = await rules();
  assert.ok(excluded.includes('exclude qname shapes::Canvas') && excluded.includes('exclude qname shapes::Circle'), `both are excluded: ${excluded}`);
  await reset(); await settle();
  await evaluate('document.activeElement.blur()'); await escape();
  ok('submenus open on hover, long menus scroll, and the menu acts on a selection');

  await reset(); await settle();

  // panning and zooming
  const pan = () => evaluate("(() => { const p = document.querySelector('#canvas > .surface')._cyreg.cy.pan(); return { x: p.x, y: p.y }; })()");
  const zoom = () => evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.zoom()");
  const inside = await nodePoint('shapes');
  const rulesBefore = (await rules()).length;
  const pan0 = await pan();
  await mouse('mouseMoved', inside.x, inside.y + 40);
  await mouse('mousePressed', inside.x, inside.y + 40, { button: 'left', clickCount: 1 });
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', inside.x + i * 15, inside.y + 40 + i * 5, { button: 'left' });
  await mouse('mouseReleased', inside.x + 90, inside.y + 70, { button: 'left', clickCount: 1 });
  await sleep(250);
  const pan1 = await pan();
  assert.ok(Math.abs(pan1.x - pan0.x - 90) < 8 && Math.abs(pan1.y - pan0.y - 30) < 8, `dragging inside a box pans: ${JSON.stringify(pan0)} -> ${JSON.stringify(pan1)}`);
  assert.equal((await rules()).length, rulesBefore, 'and does not act on the box');
  await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.fit(undefined, 30); 0");
  ok('dragging inside a box pans the picture');

  const z0 = await zoom();
  assert.equal(await evaluate("document.querySelector('button[aria-label=\"Zoom out\"], button[aria-label=\"Zoom in\"]')"), null, 'there are no zoom buttons: the wheel, pinch and keys zoom');
  await evaluate("document.querySelector('#canvas').focus()");
  const canvasKey = async (k, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); await sleep(300); };
  await canvasKey('-', 'Minus', 189);
  const zOut = await zoom();
  assert.ok(zOut < z0 * 0.9, `− zooms out: ${z0} -> ${zOut}`);
  await canvasKey('=', 'Equal', 187);
  assert.ok((await zoom()) > zOut * 1.1, 'and + zooms back in');
  const p2 = await pan();
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(150);
  assert.ok((await pan()).x < p2.x - 40, 'the arrow keys pan the focused canvas');
  ok('the canvas keys zoom and pan');

  // scrolling: pinch zooms, and the Scroll choice decides between zoom and pan
  const surfaceMid = await evaluate("(() => { const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
  const wheel = (dy, dx = 0, modifiers = 0) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: surfaceMid.x, y: surfaceMid.y, deltaX: dx, deltaY: dy, modifiers });
  const chooseScroll = (v) => evaluate(`document.querySelector('.device-switch [data-choice=${v === 'pan' ? 'trackpad' : 'mouse'}]').click()`);
  await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.zoom(1); 0");
  let w0 = await zoom();
  await wheel(-40, 0, 2); await sleep(150);
  assert.ok((await zoom()) > w0, `a pinch (Ctrl+scroll) zooms in: ${w0} -> ${await zoom()} max ${await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.maxZoom()")}`);
  await chooseScroll('pan');
  w0 = await zoom();
  let q0 = await pan();
  await wheel(60, 30); await sleep(150);
  const q1 = await pan();
  assert.ok(Math.abs((await zoom()) - w0) < 1e-6 && q1.y < q0.y - 30 && q1.x < q0.x - 10, `with the switch on trackpad, scrolling moves the picture: ${JSON.stringify([q0, q1])}`);
  await chooseScroll('zoom');
  w0 = await zoom();
  await wheel(100); await sleep(150);
  assert.ok((await zoom()) < w0, 'with it on mouse, scrolling down zooms out');
  assert.equal(await evaluate("localStorage.getItem('doxythings.scroll')"), 'mouse', 'the choice is remembered');
  assert.equal(await evaluate("document.querySelector('.device-switch [data-choice=mouse]').getAttribute('aria-checked')"), 'true', 'and the switch shows it');
  ok('pinch zooms, and scrolling zooms or pans as chosen');

  // documentation links (the site is built with fixture.tag)
  const docRow = await treeRow('Canvas');
  await mouse('mouseMoved', docRow.x, docRow.y);
  await mouse('mousePressed', docRow.x, docRow.y, { button: 'right', clickCount: 1 });
  await mouse('mouseReleased', docRow.x, docRow.y, { button: 'right', clickCount: 1 });
  await sleep(150);
  assert.equal(await evaluate("[...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Show documentation').disabled"), false);
  await evaluate("[...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Show documentation').click()"); await sleep(300);
  assert.match(await evaluate("document.querySelector('dialog.docs iframe')?.getAttribute('src') ?? ''"), /docs\/classshapes_1_1Canvas\.html$/);
  await evaluate("document.querySelector('dialog.docs button').click()"); await sleep(100);
  ok('Show documentation opens the entity’s Doxygen page');

  await search('Circle');
  assert.ok((await results()).some((r) => r.includes('shapes::Circle::Circle(double)')), `constructors show their signature: ${await results()}`);
  await evaluate("document.activeElement.blur()");
  ok('search results show signatures');

  await evaluate("window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true })");
  await evaluate("document.querySelector('#toolbar button.tool.share').click()"); await sleep(200);
  assert.match(await evaluate('window.__copied'), /^file:/);
  assert.match(await evaluate("[...document.querySelectorAll('.toast')].map((t) => t.textContent).join()"), /Link to this view copied/);
  ok('Share copies the link and says so');


  await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
  await send('Page.navigate', { url: `file://${site}/index.html#r=notvalid!!` }); await sleep(1200); await settle();
  assert.match(await evaluate("document.querySelector('.toast')?.innerText ?? ''"), /could not be read/);
  assert.ok((await boxes()) >= 1, 'the default view is still shown');
  ok('a link that cannot be read is reported, and the default view shown');

  await send('Page.navigate', { url: `file://${site}/index.html` }); await sleep(1200); await settle();
  const insideCy = "document.querySelector('#inside .surface')._cyreg.cy";
  const insideOpen = () => evaluate("document.querySelector('#inside').open");
  const insideIds = () => evaluate(`${insideCy}.nodes().map((n) => n.id())`);
  const insidePoint = (id) => evaluate(`(() => { const n = ${insideCy}.getElementById(${JSON.stringify(id)}); const r = document.querySelector('#inside .surface').getBoundingClientRect(); const p = n.renderedPosition(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
  await menu('shapes', 'Expand'); await sleep(600); // the boxes glide to their places first
  const mark = await evaluate("(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const n = cy.getElementById('c:shapes::Circle'); const z = cy.zoom(); const p = n.renderedPosition(); const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); return { x: r.left + p.x + n.renderedWidth() / 2 - 10 * z, y: r.top + p.y - n.renderedHeight() / 2 + 10 * z }; })()");
  await click(mark.x, mark.y); await sleep(1200);
  assert.ok(await insideOpen(), 'clicking the magnifier on Circle opens its inside view');
  assert.match(await evaluate("document.querySelector('#inside .inside-title').textContent"), /Inside class shapes::Circle/);
  assert.equal((await insideIds()).length, 5, 'the frame and its four members');
  assert.ok(await evaluate(`${insideCy}.edges().some((e) => e.data('kind') === 'writes')`), 'with the writes the filter hides on the canvas');
  assert.equal(await evaluate("document.querySelector('#main').inert || document.querySelector('#sidebar').inert"), false, 'the sidebar stays usable');
  ok('the magnifier on a class opens its inside view over the canvas');

  const area = await evaluate(`${insideCy}.nodes().filter((n) => n.data('label') === 'area').id()`);
  const ap = await insidePoint(area);
  await click(ap.x, ap.y); await sleep(300);
  assert.equal(await evaluate("document.querySelector('#entity h3 span').textContent"), 'area', 'clicking a member selects it in the sidebar');
  assert.ok(await evaluate(`${insideCy}.getElementById(${JSON.stringify(area)}).selected()`), 'and marks it in the panel');
  await evaluate("document.querySelector('#inside button.inherited').click()"); await sleep(1200);
  assert.equal(await evaluate("document.querySelector('#inside button.inherited').getAttribute('aria-pressed')"), 'true');
  assert.ok((await insideIds()).includes('c:shapes::Shape'), 'inherited members bring Shape’s frame');
  assert.ok(await evaluate(`${insideCy}.edges().some((e) => e.data('kind') === 'inherits')`), 'joined by its inherits line');
  ok('members select in the sidebar, and inherited members can be shown');

  const mainLayout = await evaluate("document.querySelector('#toolbar select.layout-choice').value");
  await evaluate("(() => { const s = document.querySelector('#inside select.layout-choice'); s.value = 'elk-stress'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await sleep(1200);
  assert.equal(await evaluate("localStorage.getItem('doxythings.inside-layout')"), 'elk-stress', 'the panel remembers its own layout');
  assert.equal(await evaluate("document.querySelector('#toolbar select.layout-choice').value"), mainLayout, 'apart from the main one');
  await evaluate("(() => { const s = document.querySelector('#inside select.layout-choice'); s.value = 'elk-layered'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await sleep(800);
  ok('the inside view has its own layout choice');

  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(300);
  await evaluate("[...document.querySelectorAll('#filters label')].find((l) => l.textContent.trim() === 'owns').querySelector('input').click()"); await sleep(800);
  assert.ok(await insideOpen(), 'a change of filter leaves it open');
  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(300);
  await undo(); await sleep(600);
  assert.equal(await insideOpen(), false, 'going back closes it');
  assert.ok(!(await evaluate('location.href')).includes('inside'), 'it was never in the address');
  ok('a filter change redraws the inside view; going back closes it');

  await openMenu('Circle');
  assert.ok((await menuItems()).some((i) => i.text === 'Inside view…' && !i.disabled), 'the menu offers it for a class');
  await menuClick('Inside view'); await sleep(800);
  assert.ok(await insideOpen(), 'and opens it');
  await evaluate("document.querySelector('#inside button.close').focus()");
  await escape();
  assert.equal(await insideOpen(), false, 'Escape closes it');
  await openMenu('shapes');
  assert.ok(!(await menuItems()).some((i) => i.text === 'Inside view…'), 'a namespace has none');
  await escape();
  await click(...Object.values(await treeRow('Circle'))); await sleep(200);
  await evaluate("document.querySelector('#selected-section').open = true; [...document.querySelectorAll('#entity a')].find((a) => a.textContent === 'Inside view').click()"); await sleep(800);
  assert.ok(await insideOpen(), 'the Selected panel opens it too');
  await evaluate("document.querySelector('#inside button.close').click()"); await sleep(100);
  assert.equal(await insideOpen(), false, 'Close closes it');
  ok('the context menu and the Selected panel open the inside view');

  await send('Page.navigate', { url: `file://${site}/index.html` }); await sleep(1200); await settle();
  await menu('shapes', 'Expand'); await sleep(600);
  await openMenu('Circle'); await menuClick('Inside view'); await sleep(1200);
  assert.match(await evaluate("document.querySelector('#inside .inside-findings').textContent"), /work together as one group/, 'the findings say how the members group');
  const chips = await evaluate("[...document.querySelectorAll('#inside .kind-chip')].map((b) => b.dataset.kind)");
  assert.ok(chips.includes('reads') && chips.includes('writes'), `the class's line kinds are offered: ${chips}`);
  await evaluate("document.querySelector('#inside .kind-chip[data-kind=reads]').click()"); await sleep(900);
  assert.equal(await evaluate("document.querySelector('#inside .kind-chip[data-kind=reads]').getAttribute('aria-pressed')"), 'false');
  assert.ok(!(await evaluate(`${insideCy}.edges().some((e) => e.data('kind') === 'reads')`)), 'turning reads off here hides them here');
  assert.equal(await evaluate("document.querySelector('#filters') && [...document.querySelectorAll('#filters label')].find((l) => l.textContent.trim() === 'reads').querySelector('input').checked"), false, 'without touching the main filter');
  await evaluate("document.querySelector('#inside .kind-chip[data-kind=reads]').click()"); await sleep(900);
  await evaluate("document.querySelector('#inside button.neighbours').click()"); await sleep(1200);
  assert.ok((await insideIds()).includes('c:shapes::Canvas'), 'neighbours bring in Canvas, whose total calls area');
  const line = await evaluate(`(() => { const e = ${insideCy}.edges().filter((x) => x.data('kind') === 'writes').first(); const r = document.querySelector('#inside .surface').getBoundingClientRect(); const p = e.renderedMidpoint(); return { id: e.id(), x: r.left + p.x, y: r.top + p.y }; })()`);
  await mouse('mouseMoved', line.x, line.y); await sleep(300);
  assert.match(await evaluate("document.querySelector('.line-tip').hidden ? '' : document.querySelector('.line-tip').textContent"), /writes radius_/, 'resting on a line says what it is');
  await click(line.x, line.y); await sleep(300);
  assert.match(await evaluate("document.querySelector('#entity .edge-info h3')?.textContent ?? ''"), /^writes/, 'clicking a line in the panel describes it in the sidebar');
  await evaluate("document.querySelector('#inside button.close').click()"); await sleep(100);
  ok('the inside view has findings, its own line kinds, neighbours, and lines that explain themselves');

  const codeOpen = () => evaluate("document.querySelector('#code').open");
  const codeCy = "document.querySelector('#code .surface')._cyreg.cy";
  await openMenu('Canvas'); await menuClick('Inside view'); await sleep(1200);
  const total = await evaluate(`${insideCy}.nodes().filter((n) => n.data('label') === 'total').id()`);
  const tp = await insidePoint(total);
  await click(tp.x, tp.y, 'left', 1); await mouse('mousePressed', tp.x, tp.y, { button: 'left', clickCount: 2 }); await mouse('mouseReleased', tp.x, tp.y, { button: 'left', clickCount: 2 });
  await sleep(800);
  assert.ok(await codeOpen(), 'double-clicking a method in the inside view opens its code');
  assert.ok(await insideOpen(), 'over the inside view, which stays open');
  assert.match(await evaluate("document.querySelector('#code .code-title').textContent"), /Code of method shapes::Canvas::total/);
  assert.match(await evaluate("document.querySelector('#code .code-meta').textContent"), /fixture\.cpp:41–45 · complexity 2 · 5 lines · 100% covered \(4 of 4 lines\) · called 1× · branches 2 of 2/);
  if ((await evaluate("document.querySelector('#code').dataset.mode")) !== 'code') await evaluate("document.querySelector('#code .icon-choice[data-choice=code]').click()"), await sleep(300);
  const rows = await evaluate("[...document.querySelectorAll('#code .code-line')].map((r) => [r.dataset.line, r.className, r.querySelector('.runs').textContent])");
  assert.deepEqual(rows.map((r) => r[0]), ['41', '42', '43', '44', '45'], 'the function’s lines, numbered as in the file');
  assert.deepEqual(rows.map((r) => r[2]), ['1', '1', '4', '1', ''], 'with how often the tests ran each');
  assert.ok(rows[2][1].includes('hit') && !rows[4][1].includes('hit'), 'run lines are marked; lines without code are not');
  assert.ok(await evaluate("[...document.querySelectorAll('#code .tok-keyword')].some((k) => k.textContent === 'for')"), 'the code is coloured');
  await shot('code-view');
  assert.equal(await evaluate("document.querySelector('#code button.tool.untested').getAttribute('aria-pressed')"), 'true', 'coverage shows at first');
  await evaluate("document.querySelector('#code button.tool.untested').click()"); await sleep(200);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#code .code-line .runs')).display"), 'none', 'the coverage button hides the run counts');
  assert.equal(await evaluate("localStorage.getItem('doxythings.code-coverage')"), 'off', 'and remembers it');
  await evaluate("document.querySelector('#code button.tool.untested').click()"); await sleep(200);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#code .code-line .runs')).display"), 'none', 'and shows them again');
  ok('a method’s code opens from the inside view, with its lines, coverage and measures');

  await evaluate("document.querySelector('#code .icon-choice[data-choice=flowchart]').click()"); await sleep(1500);
  assert.equal(await evaluate("localStorage.getItem('doxythings.code-mode')"), 'flowchart', 'the choice is remembered');
  const kinds = await evaluate(`${codeCy}.nodes().map((n) => n.data('kind'))`);
  assert.deepEqual(kinds, ['start', 'do', 'loop-frame', 'do', 'next', 'return', 'rule'], `the flowchart's steps, and the line under the loop's title: ${kinds}`);
  const rule = await evaluate(`(() => { const cy = ${codeCy}; const f = cy.nodes('[kind = "loop-frame"]').boundingBox(); const r = cy.nodes('[kind = "rule"]').boundingBox(); return r.w >= f.w - 4 && r.y1 > f.y1 && r.y2 < f.y2; })()`);
  assert.ok(rule, 'which runs across the frame');
  assert.ok(await evaluate(`${codeCy}.edges().some((e) => e.data('label') === 'done' && e.source().data('kind') === 'loop-frame')`), 'the loop is left from its frame when it is done');
  assert.deepEqual(await evaluate(`${codeCy}.nodes('[kind != "rule"]').map((n) => n.data('cov'))`), ['', 'run', '', 'run', '', 'run'], 'every step of total ran in the tests; the start, the loop and next iteration are not tinted');
  await evaluate("document.querySelector('#code button.tool.untested').click()"); await sleep(1200);
  assert.ok(await evaluate(`${codeCy}.nodes('[kind != "rule"]').every((n) => n.data('cov') === '')`), 'and the button takes the tints away');
  await evaluate("document.querySelector('#code button.tool.untested').click()"); await sleep(1200);
  const inView = await evaluate(`(() => { const cy = ${codeCy}; const bb = cy.elements().boundingBox(), ex = cy.extent(); return bb.x1 >= ex.x1 - 5 && bb.x2 <= ex.x2 + 5 && bb.y1 >= ex.y1 - 5 && bb.y2 <= ex.y2 + 5; })()`);
  assert.ok(inView, 'and fits the panel');
  await shot('flowchart');
  const at = (kindAndText) => evaluate(`(() => { const n = ${codeCy}.nodes().filter((x) => ${kindAndText}).first(); const r = document.querySelector('#code .surface').getBoundingClientRect(); const p = n.renderedPosition(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
  const start = await evaluate(`(() => { const n = ${codeCy}.nodes().filter((x) => x.data('kind') === 'start').first(); return [n.data('label'), n.style('background-color'), n.style('color')]; })()`);
  assert.equal(start[0], 'total()', 'the start names the function and its parameters');
  assert.notEqual(start[1], start[2], 'and is filled in a colour of its own');
  assert.equal(await evaluate(`${codeCy}.nodes().filter((x) => x.data('kind') === 'return').first().style('border-style')`), 'double', 'a way out has a double border');
  const body = await at("x.data('label').includes('area(')");
  await click(body.x, body.y); await sleep(300);
  assert.match(await evaluate("document.querySelector('#code .code-hint').textContent"), /^Calls: area/, 'clicking a step says what it calls');
  await evaluate("document.querySelector('#code .code-hint a.call').click()"); await sleep(1500);
  assert.match(await evaluate("document.querySelector('#code .code-title').textContent"), /Circle::area/, 'and a call opens that function');
  assert.equal(await evaluate("document.querySelector('#code button.tool.back').hidden"), false, 'with a way back');
  await evaluate("document.querySelector('#code button.tool.back').click()"); await sleep(1500);
  assert.match(await evaluate("document.querySelector('#code .code-title').textContent"), /Canvas::total/, 'which returns to the function before');
  assert.equal(await evaluate("document.querySelector('#code button.tool.back').hidden"), true, 'and is then gone');
  ok('the flowchart marks its start and ways out, and a step’s calls lead to their code and back');

  const frameKind = () => evaluate(`${codeCy}.nodes('[kind = "loop-frame"], [kind = "folded"]').map((n) => n.data('kind'))`);
  const clickMark = async () => {
    const at = await evaluate(`(() => { const n = ${codeCy}.nodes('[kind = "loop-frame"], [kind = "folded"]').first(); const r = document.querySelector('#code .surface').getBoundingClientRect(); const b = n.renderedBoundingBox({ includeLabels: false }); return { x: r.left + b.x2 - 16, y: r.top + b.y1 + 14, top: b.y1, right: b.x2 }; })()`);
    await click(at.x, at.y); await sleep(1200);
    return at;
  };
  assert.deepEqual(await frameKind(), ['loop-frame']);
  assert.match(await evaluate(`${codeCy}.nodes('[kind = "loop-frame"]').first().style('background-image')`), /data:image\/svg/, 'an open frame has the collapse icon');
  const markedAt = await clickMark();
  assert.deepEqual(await frameKind(), ['folded'], 'clicking the arrows at the right of a loop’s title collapses it');
  assert.match(await evaluate(`${codeCy}.nodes('[kind = "folded"]').first().data('label')`), /^for \(const auto& s : shapes_\)\n1 step$/, 'into a box saying what it holds');
  const foldedAt = await evaluate(`(() => { const b = ${codeCy}.nodes('[kind = "folded"]').first().renderedBoundingBox({ includeLabels: false }); return { top: b.y1, right: b.x2 }; })()`);
  assert.ok(Math.abs(foldedAt.top - markedAt.top) < 2 && Math.abs(foldedAt.right - markedAt.right) < 2, `with its icon where it was: ${JSON.stringify([markedAt, foldedAt])}`);
  assert.ok(await evaluate(`${codeCy}.edges().some((e) => e.data('label') === 'done' && e.source().data('kind') === 'folded')`), 'and keeps its way out');
  await sleep(500); await clickMark();
  assert.deepEqual(await frameKind(), ['loop-frame'], 'clicking them again opens it');
  await evaluate("document.querySelector('#code button.tool.fold').click()"); await sleep(1200);
  assert.deepEqual(await frameKind(), ['folded'], 'the header collapses every frame');
  await evaluate("document.querySelector('#code button.tool.unfold').click()"); await sleep(1200);
  assert.deepEqual(await frameKind(), ['loop-frame'], 'and opens every one');
  ok('frames collapse and open from their titles and the header, keeping their ways and their place');
  const wheelOver = `(() => { const s = document.querySelector('#code .surface'); const b = s.getBoundingClientRect(); s.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: 40, deltaMode: 0, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, bubbles: true, cancelable: true })); const cy = ${codeCy}; return { zoom: cy.zoom(), y: cy.pan().y }; })()`;
  const device = await evaluate("document.querySelector('.device-switch [aria-checked=true]')?.dataset.choice");
  await evaluate("document.querySelector('.device-switch [data-choice=trackpad]').click()");
  const still = await evaluate(`({ zoom: ${codeCy}.zoom(), y: ${codeCy}.pan().y })`);
  const panned = await evaluate(wheelOver);
  assert.ok(panned.zoom === still.zoom && panned.y !== still.y, `with the trackpad switch, scrolling the flowchart pans: ${JSON.stringify([still, panned])}`);
  await evaluate("document.querySelector('.device-switch [data-choice=mouse]').click()");
  const zoomed = await evaluate(wheelOver);
  assert.ok(zoomed.zoom !== panned.zoom, 'with the mouse switch, it zooms');
  if (device) await evaluate(`document.querySelector('.device-switch [data-choice=${device}]').click()`);
  assert.equal(await evaluate(`${codeCy}.nodes().filter((x) => x.data('kind') === 'loop-frame').first().data('head')`), 'run', 'the loop’s head is tinted behind its title');
  // Double-click the loop's frame on its title, away from the icon that collapses it.
  const loop = await evaluate(`(() => { const n = ${codeCy}.nodes().filter((x) => x.data('kind') === 'loop-frame').first(); const r = document.querySelector('#code .surface').getBoundingClientRect(); const b = n.renderedBoundingBox({ includeLabels: false }); return { x: r.left + b.x1 + 40, y: r.top + b.y1 + 14 }; })()`);
  await click(loop.x, loop.y); await mouse('mousePressed', loop.x, loop.y, { button: 'left', clickCount: 2 }); await mouse('mouseReleased', loop.x, loop.y, { button: 'left', clickCount: 2 });
  await sleep(500);
  assert.equal(await evaluate("document.querySelector('#code').dataset.mode"), 'code', 'double-clicking a step shows its code');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#code .code-line.marked')].map((r) => r.dataset.line)"), ['43'], 'with its line marked');
  await evaluate("document.querySelector('#code button.close').focus()"); await escape();
  assert.equal(await codeOpen(), false, 'Escape closes the code');
  assert.ok(await insideOpen(), 'and only the code');
  await evaluate("document.querySelector('#inside button.close').click()"); await sleep(100);
  ok('the code view switches to a flowchart, whose steps lead back to their code');

  await click(...Object.values(await treeRow('Canvas'))); await sleep(200);
  await menu('Canvas', 'Expand'); await sleep(600);
  await openMenu('total');
  assert.ok((await menuItems()).some((i) => i.text === 'View code / flowchart…' && !i.disabled), 'the menu offers a method’s code');
  await menuClick('View code'); await sleep(1200);
  assert.ok(await codeOpen(), 'and opens it');
  assert.equal(await evaluate("document.querySelector('#code').dataset.mode"), 'code', 'as last shown');
  await evaluate('history.back()'); await sleep(600);
  assert.equal(await codeOpen(), false, 'going back closes it');
  await click(...Object.values(await treeRow('total'))); await sleep(200);
  await evaluate("document.querySelector('#selected-section').open = true");
  assert.match(await evaluate("document.querySelector('#entity .entity-measures').textContent"), /complexity 2 · 5 lines.*100% covered/, 'the sidebar gives its measures');
  await evaluate("[...document.querySelectorAll('#entity a')].find((a) => a.textContent === 'Code').click()"); await sleep(800);
  assert.ok(await codeOpen(), 'and a link to its code');
  await evaluate("document.querySelector('#code button.close').click()"); await sleep(100);
  await openMenu('Canvas');
  assert.ok(!(await menuItems()).some((i) => i.text.startsWith('View code')), 'a class has no code to view');
  await escape();
  ok('the menu and the sidebar open a function’s code; going back closes it');

  const mainLine = await evaluate("(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const e = cy.edges().filter((x) => x.data('kind') === 'calls').first(); const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); const p = e.renderedMidpoint(); return { x: r.left + p.x, y: r.top + p.y }; })()");
  await mouse('mouseMoved', mainLine.x, mainLine.y); await sleep(300);
  assert.match(await evaluate("document.querySelector('.line-tip').hidden ? '' : document.querySelector('.line-tip').textContent"), / calls /, 'lines on the canvas say what they are on hover');
  await mouse('mouseMoved', 5, 500); await sleep(200);
  assert.equal(await evaluate("document.querySelector('.line-tip').hidden"), true, 'and the note goes when the pointer leaves');
  assert.equal(await evaluate("document.querySelector('.status .cycles').hidden"), true, 'the fixture has no dependency cycles to report');
  ok('hovering a line explains it');

  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(300);
  await evaluate("document.querySelector('#filters .icon-choice[data-choice=in]').click()"); await sleep(300);
  const glowing = "document.querySelector('#canvas > .surface')._cyreg.cy.nodes().some((n) => n.numericStyle('underlay-opacity') > 0 && !n.selected())";
  assert.ok(await evaluate(glowing), 'fan-in makes boxes glow');
  assert.match(await evaluate("document.querySelector('.status').textContent"), /glow: deeper is more depended on; most: /);
  assert.equal(await evaluate("localStorage.getItem('doxythings.heat')"), 'in', 'the choice is remembered');
  assert.ok(!(await evaluate('location.href')).includes('heat'), 'but is not part of the link');
  for (const [mode, says] of [['complexity', /deeper is more complex/], ['size', /deeper is longer/], ['untested', /never ran; most: /], ['risk', /riskier to change: complex code the tests do not run; most: /]]) {
    await evaluate(`document.querySelector('#filters .icon-choice[data-choice=${mode}]').click()`); await sleep(300);
    assert.match(await evaluate("document.querySelector('.status').textContent"), says, `glowing by ${mode} says what it means: ${await evaluate("document.querySelector('.status').textContent + ' | ' + [...document.querySelectorAll('#filters .icon-choice')].map((b) => b.dataset.choice).join(',')")}`);
    assert.ok(await evaluate(glowing), `${mode} makes boxes glow`);
  }
  await evaluate("document.querySelector('#filters .icon-choice[data-choice=none]').click()"); await sleep(300);
  assert.ok(!(await evaluate(glowing)), 'no glow takes it away');
  await evaluate("document.querySelector('#toolbar button.tool.filter').click()"); await sleep(300);
  ok('boxes can glow by fan-in, complexity, size, untested lines and risk');

  const savedSteps = await rules();
  await evaluate("document.querySelector('#toolbar button.tool.bookmark').click()"); await sleep(200);
  assert.ok(await evaluate("document.querySelector('#saved-views').matches(':popover-open')"), 'the bookmark button drops down the saved views');
  await evaluate("(() => { const i = document.querySelector('#saved-views input'); i.value = 'shapes open'; i.form.requestSubmit(); })()"); await sleep(200);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#saved-views .saved-name')].map((b) => b.textContent)"), ['shapes open']);
  await reset(); await settle();
  await evaluate("document.querySelector('#saved-views').matches(':popover-open') || document.querySelector('#toolbar button.tool.bookmark').click()"); await sleep(200);
  await evaluate("[...document.querySelectorAll('#saved-views .saved-name')][0].click()"); await settle();
  assert.deepEqual(await rules(), savedSteps, 'opening a saved view brings its steps back');
  assert.equal(await evaluate("document.querySelector('#saved-views').matches(':popover-open')"), false, 'and closes the list');
  await evaluate("document.querySelector('#toolbar button.tool.bookmark').click()"); await sleep(200);
  await evaluate("document.querySelector('#saved-views .saved-remove').click()"); await sleep(100);
  assert.equal(await evaluate("document.querySelectorAll('#saved-views .saved-name').length"), 0, 'a saved view can be forgotten');
  await escape();
  ok('views can be saved under a name, opened and forgotten');

  await evaluate("window.__saved = []; URL.createObjectURL = (b) => { window.__saved.push(b.size); return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }");
  await evaluate("document.querySelector('#toolbar button.tool.export').click()"); await sleep(1500);
  assert.ok((await evaluate('window.__saved[0]')) > 1000, 'the export button makes a picture');
  assert.equal(await evaluate('window.__name'), 'code-view.png');
  ok('the view can be saved as a picture');

  await openMenu('Shape');
  await menuClick('What depends on this'); await settle(); await sleep(1500);
  assert.ok((await rules()).some((r) => /focus .*Shape.* in, all the way/.test(r)), `the menu focuses on what depends on it: ${await rules()}`);
  ok('What depends on this focuses on everything that uses it');

  // the focus bar, the badges, and the menu while a focus is on
  const bar = () => evaluate("(() => { const b = document.querySelector('#focus-bar'); return { shown: !b.hidden, chips: [...b.querySelectorAll('.focus-chip .chip-name')].map((c) => c.textContent), depths: [...b.querySelectorAll('.depth')].map((d) => d.textContent), framed: document.querySelector('#canvas').classList.contains('focused') }; })()");
  let state = await bar();
  assert.ok(state.shown && state.framed, `a focus shows the bar and frames the picture: ${JSON.stringify(state)}`);
  assert.deepEqual(state.depths, ['∞'], 'the chip shows its depth');
  assert.doesNotMatch(await evaluate("document.querySelector('#focus-bar').textContent"), /null/, 'one focus has no stray text');
  const badges = () => evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.nodes('[badge]').map((n) => n.data('badge'))");
  const marks = await badges();
  assert.ok(marks.some((b) => b === '−  ◎ ∞  +') && marks.includes('1'), `focused boxes carry a target, pulled-in ones their hops: ${marks}`);
  await evaluate("document.querySelector('#focus-bar .focus-stepper button').click()"); await settle();
  assert.ok((await rules()).some((r) => /focus .*Shape.* in, 9 hops/.test(r)), `minus steps down from all the way: ${await rules()}`);
  await sleep(1500);
  await evaluate("document.querySelector('#focus-bar .icon-choice[data-choice=both]').click()"); await settle();
  assert.ok((await rules()).some((r) => /focus .*Shape.* both, 9 hops/.test(r)), `the bar sets which way: ${await rules()}`);
  const stepperEnd = (end) => evaluate(`(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const n = cy.nodes('[?focal]').first(); cy.zoom(1.3); cy.center(n); const z = cy.zoom(); const p = n.renderedPosition(); const w = n.data('badgeW'); const x = n.data('badgeX') + (${JSON.stringify(end)} === 'minus' ? -w / 2 + 5 : w / 2 - 5); const r = document.querySelector('#canvas > .surface').getBoundingClientRect(); return { x: r.left + p.x + x * z, y: r.top + p.y - n.renderedHeight() / 2 + 10 * z }; })()`);
  await sleep(1000);
  let end = await stepperEnd('minus'); await sleep(100); await click(end.x, end.y); await settle();
  assert.ok((await rules()).some((r) => /focus .*Shape.* both, 8 hops/.test(r)), `the minus on a focused box steps its depth down: ${await rules()}`);
  await sleep(1000);
  end = await stepperEnd('plus'); await sleep(100); await click(end.x, end.y); await settle();
  assert.ok((await rules()).some((r) => /focus .*Shape.* both, 9 hops/.test(r)), `and the plus steps it up: ${await rules()}`);
  await shot('focus-stepper');
  await openMenu('Circle');
  let texts = (await menuItems()).map((i) => i.text);
  assert.ok(texts.includes('Add to focus') && texts.includes('Focus on this only') && !texts.some((t) => t.startsWith('Remove from focus')), `a pulled-in entity can be added: ${texts}`);
  await menuClick('Add to focus'); await settle();
  state = await bar();
  await shot('focus-bar');
  assert.equal(state.chips.length, 2, `adding makes a second chip: ${JSON.stringify(state)}`);
  assert.ok(await evaluate("!!document.querySelector('#focus-bar .depth.all')"), 'two focuses get a control for all of them');
  await openMenu('Circle');
  texts = (await menuItems()).map((i) => i.text);
  assert.ok(texts.includes('Remove from focus') && texts.includes('Depth▸'), `a focused entity can be removed or deepened: ${texts}`);
  await menuClick('Remove from focus'); await settle();
  assert.equal((await bar()).chips.length, 1, 'removing takes its chip away');
  await openMenu('Shape');
  assert.ok((await menuItems()).some((i) => i.text === 'Remove from focus (ends the focus)'), 'the last one says it ends the focus');
  await escape();
  await evaluate("document.querySelector('#canvas').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await settle();
  state = await bar();
  assert.ok(!state.shown && !state.framed && !(await rules()).some((r) => r.startsWith('focus')), `Escape on the picture ends the focus: ${JSON.stringify(state)}`);
  ok('the focus bar shows and changes the focus, boxes show their hops, and the menu adds and removes');

  await send('Page.navigate', { url: `file://${site}/index.html` }); await sleep(1200); await settle();
  const layoutIds = await evaluate("[...document.querySelector('select[aria-label=Layout]').options].map(o => o.value)");
  assert.ok(layoutIds.length >= 4 && layoutIds.some((id) => id.startsWith('elk')) && layoutIds.some((id) => id.startsWith('cy')), `layouts: ${layoutIds}`);
  await evaluate("(() => { const s = document.querySelector('select[aria-label=Layout]'); s.value = 'elk-stress'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  let animated = false;
  for (let i = 0; i < 12 && !animated; i++) { await sleep(40); animated = await evaluate("document.querySelector('#canvas > .surface')._cyreg.cy.animated()"); }
  assert.ok(animated, 'changing the layout animates the boxes to their new places');
  await settle();
  for (const id of layoutIds) {
    await evaluate(`(() => { const s = document.querySelector('select[aria-label=Layout]'); s.value = ${JSON.stringify(id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle(); await sleep(300);
    assert.ok((await boxes()) >= 1, `${id} draws boxes`);
    const inView = await evaluate("(() => { const cy = document.querySelector('#canvas > .surface')._cyreg.cy; const bb = cy.elements().boundingBox(), ex = cy.extent(); return bb.x1 >= ex.x1 - 5 && bb.x2 <= ex.x2 + 5 && bb.y1 >= ex.y1 - 5 && bb.y2 <= ex.y2 + 5; })()");
    assert.ok(inView, `${id} fits the picture on screen`);
  }
  await send('Page.navigate', { url: `file://${site}/index.html` }); await sleep(1200); await settle();
  assert.equal(await evaluate("document.querySelector('select[aria-label=Layout]').value"), layoutIds[layoutIds.length - 1], 'the choice is remembered');
  await evaluate("(() => { const s = document.querySelector('select[aria-label=Layout]'); s.value = 'elk-layered'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await settle();
  ok('every layout draws and fits, and the choice is remembered');

  assert.deepEqual(problems, [], `page errors:\n${problems.join('\n')}`);
  ok('no errors on the page');
  console.log('smoke test passed');
} catch (e) {
  await shot('failure').catch(() => {});
  console.error('FAILED:', e.message);
  console.error('page errors:', problems);
  console.error('selection panel:', (await evaluate("document.querySelector('#entity').innerHTML").catch(() => '?')).slice(-900));
  process.exitCode = 1;
} finally {
  chrome.kill();
  process.exit(process.exitCode ?? 0);
}
