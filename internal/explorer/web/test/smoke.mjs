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
const cyNodes = () => evaluate("document.querySelector('.surface')._cyreg.cy.nodes().map(n => n.id())");
const nodePoint = (label) => evaluate(`(() => { const cy = document.querySelector('.surface')._cyreg.cy; const n = cy.nodes().filter(x => x.data('label').startsWith(${JSON.stringify(label)})).first(); const r = document.querySelector('.surface').getBoundingClientRect(); const p = n.renderedPosition(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
const treeRow = (name) => evaluate(`(() => { const row = [...document.querySelectorAll('#tree .row')].find(r => r.querySelector('.name').textContent === ${JSON.stringify(name)}); row.scrollIntoView({ block: 'nearest' }); const b = row.getBoundingClientRect(); return { x: b.left + 60, y: b.top + b.height / 2 }; })()`);
const rules = () => evaluate("[...document.querySelectorAll('#recipe ol.rules li span:first-child')].map(s => s.textContent)");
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
  assert.deepEqual(await cyNodes(), ['c:shapes'], 'the default view shows the named namespace only');
  ok('the default view is the namespace level');

  await click(...Object.values(await treeRow('shapes')));
  assert.match(await evaluate("document.querySelector('#entity').innerText"), /Namespace · shapes/);
  ok('clicking a tree row selects it and describes it');

  const canvasRow = await treeRow('Canvas');
  await mouse('mouseMoved', canvasRow.x, canvasRow.y);
  await mouse('mousePressed', canvasRow.x, canvasRow.y, { button: 'right', clickCount: 1 });
  await mouse('mouseReleased', canvasRow.x, canvasRow.y, { button: 'right', clickCount: 1 });
  await sleep(150);
  const items = await evaluate("[...document.querySelectorAll('#menu button')].map(b => b.textContent)");
  assert.ok(['Select', 'Expand', 'Expand all levels', 'Collapse', 'Exclude', 'Focus▸'].every((i) => items.includes(i)), `menu items: ${items}`);
  ok('right-clicking an entity opens its menu');

  const before = await boxes();
  await evaluate("[...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Expand').click()");
  await settle();
  assert.deepEqual(await rules(), ['expand qname shapes, depth 1', 'expand qname shapes::Canvas, depth 1'], 'expanding an entity that is not shown reveals it first');
  assert.ok((await boxes()) > before, 'expanding shows more boxes');
  assert.match(await evaluate('location.hash'), /^#r=/, 'the recipe is in the URL');
  await shot('expanded');
  ok('Expand from the menu adds a rule, draws more, and updates the URL');

  const url = await evaluate('location.href');
  await button('#recipe', 'Undo'); await settle();
  assert.deepEqual(await rules(), []);
  assert.equal(await evaluate('location.hash'), '');
  await button('#recipe', 'Redo'); await settle();
  assert.equal((await rules()).length, 2);
  ok('undo and redo step through the recipe');

  const navigate = async (js) => { await evaluate(js); await sleep(500); await settle(); };
  await navigate('history.back()');
  assert.equal((await rules()).length, 0, 'the browser’s Back button undoes');
  assert.equal(await evaluate('location.hash'), '', 'and the address is plain again');
  await navigate('history.forward()');
  assert.equal((await rules()).length, 2, 'Forward redoes');
  await button('#recipe', 'Undo'); await settle(); await sleep(400);
  assert.equal((await rules()).length, 0, 'the page’s own Undo still works');
  await navigate('history.forward()');
  assert.equal((await rules()).length, 2, 'and the browser follows it: Forward redoes');
  await button('#recipe', 'Undo'); await settle(); await sleep(400);
  await button('#recipe', 'Redo'); await settle(); await sleep(400);
  assert.equal((await rules()).length, 2, 'Undo then Redo from the page returns');
  await navigate('history.back()');
  assert.equal((await rules()).length, 0, 'and Back still undoes after that');
  await navigate('history.forward()');
  ok('browser Back and Forward are undo and redo');

  const p = await nodePoint('Circle');
  assert.ok(p.x > 0 && p.y > 0 && p.x < 1500 && p.y < 950, `the box is on screen, at ${JSON.stringify(p)}`);
  await click(p.x, p.y);
  await sleep(200);
  assert.match(await evaluate("document.querySelector('#entity').innerText"), /Class · shapes::Circle/);
  assert.ok(!(await evaluate("document.querySelector('#entity').innerText")).includes('null'), 'no stray null text');
  ok('clicking a box on the canvas selects the entity');

  const lit = () => evaluate("(() => { const cy = document.querySelector('.surface')._cyreg.cy; return { edges: cy.edges('.lit').map((e) => e.id()), nodes: cy.nodes('.lit').map((n) => n.data('label')), faded: cy.elements('.faded').length, total: cy.elements().length }; })()");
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
  await button('#recipe', 'Reset'); await settle();
  const top = async () => { const q = await nodePoint('shapes'); const h = await evaluate("document.querySelector('.surface')._cyreg.cy.nodes().filter(n => n.data('label').startsWith('shapes')).first().renderedHeight()"); return { x: q.x, y: q.y - h / 2 + 8 }; };
  let t = await top();
  await click(t.x, t.y, 'left', 1); await click(t.x, t.y, 'left', 2); await settle();
  const opened = await boxes();
  assert.ok(opened > 1, 'a double click opens a namespace');
  t = await top();
  await click(t.x, t.y, 'left', 1); await click(t.x, t.y, 'left', 2); await settle();
  assert.equal(await boxes(), 1, 'and another closes it again, though its classes still hide their members');
  ok('double-clicking a box drills into it');

  await button('#recipe', 'Reset'); await settle();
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
  assert.match(await evaluate("document.querySelector('#entity').innerText"), /total/);
  assert.equal(await evaluate("document.querySelector('#toolbar input[type=search]').value"), '', 'the box is cleared');
  ok('search lists matches, reports a miss, and Enter reveals and selects');

  await button('#recipe', 'Reset'); await settle();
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

  await button('#recipe', 'Reset'); await settle();
  await button('#recipe', 'Undo'); await settle();
  await send('Page.navigate', { url });
  await sleep(1200); await settle();
  assert.deepEqual(await rules(), ['expand qname shapes, depth 1', 'expand qname shapes::Canvas, depth 1'], 'a shared link restores the recipe');
  ok('a link with the recipe in it reproduces the view');
  await shot('final');

  await sleep(500); // let Cytoscape draw, so the edge's route is known
  const edgePoint = await evaluate(`(() => { const cy = document.querySelector('.surface')._cyreg.cy; const e = cy.edges().filter(x => x.data('kind') === 'inherits').first(); const r = document.querySelector('.surface').getBoundingClientRect(); const pts = [e.sourceEndpoint(), ...(e.segmentPoints() || []), e.targetEndpoint()]; let best = null, len = -1; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y); if (l > len) { len = l; best = { x: (pts[i].x + pts[i-1].x) / 2, y: (pts[i].y + pts[i-1].y) / 2 }; } } const z = cy.zoom(), p = cy.pan(); return { x: r.left + best.x * z + p.x, y: r.top + best.y * z + p.y }; })()`);
  await click(edgePoint.x, edgePoint.y); await sleep(250);
  const edgeText = await evaluate("document.querySelector('#entity .edge-info')?.innerText ?? ''");
  assert.match(edgeText, /Inherits|inherits/i, `clicking a line describes it: ${edgeText}`);
  assert.ok(/shapes::Circle/.test(edgeText) && /shapes::Shape/.test(edgeText), 'and names both ends');
  ok('clicking a line explains the relation');

  assert.equal(await evaluate("document.querySelector('.surface')._cyreg.cy.nodes().some(n => n.grabbable())"), false, 'boxes cannot be dragged out of the layout');
  ok('boxes are not draggable');

  const legend = await evaluate("document.querySelector('#legend').textContent");
  assert.match(legend, /not shown yet/);
  ok('the legend explains the marks');

  assert.ok(!(await cyNodes()).some((id) => id.includes('generatedOne')), 'generated entities are hidden by default');
  assert.match(await evaluate("document.querySelector('#recipe').innerText"), /Show generated entities/);
  await evaluate("[...document.querySelectorAll('#recipe label')].find(l => l.textContent.includes('Show generated')).querySelector('input').click()");
  await settle();
  assert.ok((await cyNodes()).some((id) => id.includes('generatedOne')), 'and appear when asked for');
  await evaluate("[...document.querySelectorAll('#recipe label')].find(l => l.textContent.includes('Show generated')).querySelector('input').click()");
  await settle();
  ok('generated entities are hidden unless asked for');

  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /^Excluded$/, 'the list says nothing is excluded at first');
  await menu('shapes', 'Exclude'); await settle();
  assert.equal(await evaluate("document.querySelector('.notice').hidden"), false, 'excluding everything explains the empty canvas');
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(1\)/);
  assert.match(await evaluate("document.querySelector('#excluded').textContent"), /shapes/);
  await evaluate("[...document.querySelectorAll('#excluded button')].find(b => b.textContent === 'Include').click()"); await settle();
  assert.ok((await boxes()) > 1, 'Include brings the excluded entity back, as it was');
  assert.equal(await evaluate("document.querySelector('#excluded-summary').textContent"), 'Excluded');
  await menu('shapes', 'Exclude'); await settle();
  await evaluate("[...document.querySelectorAll('#recipe label')].find(l => l.textContent.includes('Show generated'))?.remove(); 0");
  await button('#recipe', 'Reset'); await settle();
  await menu('shapes', 'Expand'); await menu('Canvas', 'Exclude');
  await menu('Circle', 'Exclude');
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(2\)/);
  await evaluate("[...document.querySelectorAll('#excluded button')].find(b => b.textContent === 'Include all').click()"); await settle();
  assert.equal(await evaluate("document.querySelector('#excluded-summary').textContent"), 'Excluded', 'Include all clears the list');
  await button('#recipe', 'Undo'); await settle();
  assert.match(await evaluate("document.querySelector('#excluded-summary').textContent"), /Excluded \(2\)/, 'in one undo step');
  await button('#recipe', 'Reset'); await settle();
  await menu('shapes', 'Exclude'); await settle();
  await evaluate("[...document.querySelectorAll('.notice button')].find(b => b.textContent === 'Reset').click()"); await settle();
  assert.equal(await evaluate("document.querySelector('.notice').hidden"), true);
  ok('an empty view says why, and Reset recovers');

  const width = () => evaluate("document.querySelector('.surface').getBoundingClientRect().width");
  const full = await width();
  await evaluate("document.querySelector('.toolbar button').click()"); await sleep(400);
  assert.ok((await width()) > full + 200, `hiding the sidebar gives the canvas the room: ${full} -> ${await width()}`);
  assert.equal(await evaluate("document.querySelector('.surface')._cyreg.cy.width() > 1000"), true, 'and the drawing is resized to match');
  await evaluate("document.querySelector('.toolbar button').click()"); await sleep(400);
  assert.equal(Math.round(await width()), Math.round(full));
  ok('hiding and showing the sidebar resizes the canvas');


  // eyes, per-entity overrides and member visibility
  await menu('shapes', 'Expand'); await menu('Canvas', 'Expand');
  const eye = (name) => evaluate(`(() => { const row = [...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)}); const b = row.querySelector('.eye'); return { title: b.title, disabled: b.disabled }; })()`);
  const clickEye = (name) => evaluate(`[...document.querySelectorAll('#tree .row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(name)}).querySelector('.eye').click()`);
  const labels = () => evaluate("document.querySelector('.surface')._cyreg.cy.nodes().map((n) => n.data('label'))");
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

  const edgesNow = () => evaluate("document.querySelector('.surface')._cyreg.cy.edges().length");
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
  await evaluate("[...document.querySelectorAll('#recipe label')].find((l) => l.textContent.trim() === 'private').querySelector('input').click()");
  await settle();
  assert.ok(!(await labels()).includes('shapes_'), 'turning private off hides private members');
  await openMenu('Canvas'); await menuClick('Members shown here'); await sleep(100);
  await menuClick('private'); await settle(); await escape();
  assert.ok((await labels()).includes('shapes_'), 'but one entity can show its own');
  assert.equal(await evaluate("document.querySelectorAll('#tree .override').length"), 1);
  ok('member access levels can be hidden globally and per entity');
  // the same overrides from the right-click menu
  await button('#recipe', 'Reset'); await settle();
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
  await button('#recipe', 'Reset'); await settle();
  ok('the right-click menu has the per-entity toggles, and Include');

  // submenus open on hover after a moment, and long menus scroll
  await openMenu('shapes');
  const focusAt = await evaluate("(() => { const b = [...document.querySelectorAll('#menu button')].find((x) => x.textContent.startsWith('Focus')); const r = b.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()");
  await mouse('mouseMoved', focusAt.x, focusAt.y);
  await sleep(200);
  assert.equal(await evaluate("document.querySelectorAll('#menu .submenu').length"), 0, 'not straight away');
  await sleep(500);
  assert.equal(await evaluate("document.querySelectorAll('#menu .submenu').length"), 1, 'but after resting on the item');
  assert.ok((await menuItems()).some((i) => i.text === '2 hops'));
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
  assert.doesNotMatch(await evaluate("document.querySelector('#entity').innerText"), /Expand|Collapse/, 'the panel has no action buttons');
  await openMenu('Canvas');
  assert.ok(await evaluate("document.querySelector('#menu .menu-heading')?.textContent === '2 selected'"), 'the menu says it acts on the selection');
  await menuClick('Exclude'); await settle();
  const excluded = await rules();
  assert.ok(excluded.includes('exclude qname shapes::Canvas') && excluded.includes('exclude qname shapes::Circle'), `both are excluded: ${excluded}`);
  await button('#recipe', 'Reset'); await settle();
  await evaluate('document.activeElement.blur()'); await escape();
  ok('submenus open on hover, long menus scroll, and the menu acts on a selection');

  await button('#recipe', 'Reset'); await settle();

  // panning and zooming
  const pan = () => evaluate("(() => { const p = document.querySelector('.surface')._cyreg.cy.pan(); return { x: p.x, y: p.y }; })()");
  const zoom = () => evaluate("document.querySelector('.surface')._cyreg.cy.zoom()");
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
  await evaluate("document.querySelector('.surface')._cyreg.cy.fit(undefined, 30); 0");
  ok('dragging inside a box pans the picture');

  const z0 = await zoom();
  await evaluate("document.querySelector('button[aria-label=\"Zoom out\"]').click()"); await sleep(300);
  const zOut = await zoom();
  assert.ok(zOut < z0 * 0.9, `the − button zooms out: ${z0} -> ${zOut}`);
  await evaluate("document.querySelector('button[aria-label=\"Zoom in\"]').click()"); await sleep(300);
  assert.ok((await zoom()) > zOut * 1.1, 'and the + button zooms back in');
  await evaluate("document.querySelector('#canvas').focus()");
  const p2 = await pan();
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(150);
  assert.ok((await pan()).x < p2.x - 40, 'the arrow keys pan the focused canvas');
  ok('zoom buttons and canvas keys work');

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
  await button('#recipe', 'Copy link'); await sleep(200);
  assert.match(await evaluate('window.__copied'), /^file:/);
  assert.equal(await evaluate("[...document.querySelectorAll('#recipe button')].map(b => b.textContent).includes('Copied')"), true);
  ok('Copy link says it copied');


  await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
  await send('Page.navigate', { url: `file://${site}/index.html#r=notvalid!!` }); await sleep(1200); await settle();
  assert.match(await evaluate("document.querySelector('.toast')?.innerText ?? ''"), /could not be read/);
  assert.ok((await boxes()) >= 1, 'the default view is still shown');
  ok('a link that cannot be read is reported, and the default view shown');

  await send('Page.navigate', { url: `file://${site}/index.html` }); await sleep(1200); await settle();
  const layoutIds = await evaluate("[...document.querySelector('select[aria-label=Layout]').options].map(o => o.value)");
  assert.ok(layoutIds.length >= 4 && layoutIds.some((id) => id.startsWith('elk')) && layoutIds.some((id) => id.startsWith('cy')), `layouts: ${layoutIds}`);
  await evaluate("(() => { const s = document.querySelector('select[aria-label=Layout]'); s.value = 'elk-stress'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  let animated = false;
  for (let i = 0; i < 12 && !animated; i++) { await sleep(40); animated = await evaluate("document.querySelector('.surface')._cyreg.cy.animated()"); }
  assert.ok(animated, 'changing the layout animates the boxes to their new places');
  await settle();
  for (const id of layoutIds) {
    await evaluate(`(() => { const s = document.querySelector('select[aria-label=Layout]'); s.value = ${JSON.stringify(id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await settle(); await sleep(300);
    assert.ok((await boxes()) >= 1, `${id} draws boxes`);
    const inView = await evaluate("(() => { const cy = document.querySelector('.surface')._cyreg.cy; const bb = cy.elements().boundingBox(), ex = cy.extent(); return bb.x1 >= ex.x1 - 5 && bb.x2 <= ex.x2 + 5 && bb.y1 >= ex.y1 - 5 && bb.y2 <= ex.y2 + 5; })()");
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
