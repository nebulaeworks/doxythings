import test from 'node:test';
import assert from 'node:assert/strict';
import { LayoutEngine } from '../src/layout/LayoutEngine.js';
import { LayoutSwitcher } from '../src/layout/LayoutSwitcher.js';

class Named extends LayoutEngine {
  constructor(name) {
    super();
    this.name = name;
  }
  async layout() {
    return this.name;
  }
}
const choices = () => [
  { id: 'a', label: 'A', engine: new Named('a') },
  { id: 'b', label: 'B', engine: new Named('b') },
];
const memory = (initial = {}) => ({
  data: { ...initial },
  getItem(k) {
    return this.data[k] ?? null;
  },
  setItem(k, v) {
    this.data[k] = v;
  },
});

test('the first choice is the default and layouts go to the chosen engine', async () => {
  const s = new LayoutSwitcher(choices());
  assert.equal(s.current, 'a');
  assert.equal(await s.layout({}), 'a');
  s.choose('b');
  assert.equal(await s.layout({}), 'b');
  s.choose('nonsense');
  assert.equal(s.current, 'b', 'an unknown choice is ignored');
  assert.deepEqual(s.choices, [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ]);
});

test('the choice is remembered, and storage that fails is ignored', () => {
  const store = memory();
  new LayoutSwitcher(choices(), store).choose('b');
  assert.equal(new LayoutSwitcher(choices(), store).current, 'b');
  assert.equal(new LayoutSwitcher(choices(), memory({ [LayoutSwitcher.KEY]: 'gone' })).current, 'a');
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  const s = new LayoutSwitcher(choices(), broken);
  s.choose('b');
  assert.equal(s.current, 'b');
});
