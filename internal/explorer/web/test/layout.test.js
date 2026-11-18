import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fixtureGraph } from './fixture.js';
import { ViewDeriver } from '../src/derive/ViewDeriver.js';
import { Recipe } from '../src/recipe/Recipe.js';
import { ExpandRule } from '../src/recipe/ExpandRule.js';
import { Matcher } from '../src/recipe/Matcher.js';
import { ElkLayoutEngine } from '../src/layout/ElkLayoutEngine.js';

// The vendored ELK is a classic script; run it as a CommonJS module.
const mod = { exports: {} };
const code = readFileSync(new URL('../vendor/elk.bundled.js', import.meta.url), 'utf8');
new Function('module', 'exports', 'require', code)(mod, mod.exports, createRequire(import.meta.url));
const Elk = mod.exports.default ?? mod.exports;

const expand = (qname) => new ExpandRule(new Matcher({ qname }), 1);

test('every edge starts on its source box and ends on its target box', async () => {
  const recipe = Recipe.empty().withRule(expand('shapes')).withRule(expand('shapes::Canvas'));
  const view = new ViewDeriver().derive(fixtureGraph(), recipe);
  const layout = await new ElkLayoutEngine(new Elk(), (t) => t.length * 7 + 20).layout(view);
  assert.ok(view.edges.length > 5);
  // Distance from a point to the border of a box, whether outside or inside it.
  const near = (p, b) => {
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width));
    const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
    if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
    return Math.min(p.x - b.x, b.x + b.width - p.x, p.y - b.y, b.y + b.height - p.y);
  };
  for (const e of view.edges) {
    const route = layout.routes.get(e.id);
    assert.ok(route, `${e.id} has a route`);
    const from = near(route[0], layout.boxes.get(e.from.id));
    const to = near(route[route.length - 1], layout.boxes.get(e.to.id));
    assert.ok(from < 1.5 && to < 1.5, `${e.id} ends ${from} and ${to} from its boxes`);
  }
});

test('a view with too many edges is laid out without routes', async () => {
  const recipe = Recipe.empty().withRule(expand('shapes')).withRule(expand('shapes::Canvas'));
  const view = new ViewDeriver().derive(fixtureGraph(), recipe);
  const original = ElkLayoutEngine.MAX_ROUTED_EDGES;
  ElkLayoutEngine.MAX_ROUTED_EDGES = 3;
  try {
    const layout = await new ElkLayoutEngine(new Elk(), (t) => t.length * 7 + 20).layout(view);
    assert.equal(layout.routes.size, 0, 'the renderer draws these edges itself');
    assert.ok(layout.boxes.size > 0);
  } finally {
    ElkLayoutEngine.MAX_ROUTED_EDGES = original;
  }
});
