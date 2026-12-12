import test from 'node:test';
import assert from 'node:assert/strict';
import { WheelGestures } from '../src/render/WheelGestures.js';

const ev = (props) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, ...props });
const notch = ev({ deltaY: 100, wheelDeltaY: -120 });
const swipe = ev({ deltaX: 0.5, deltaY: 4 });
const fast = ev({ deltaY: 96 });
const pinch = ev({ deltaY: -3.2, ctrlKey: true });
const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test('a mouse zooms, a trackpad pans, and a pinch always zooms', () => {
  const g = new WheelGestures();
  g.choose('mouse');
  assert.equal(g.meaning(notch), 'zoom');
  assert.equal(g.meaning(swipe), 'zoom', 'once chosen, the switch is not second-guessed');
  g.choose('trackpad');
  assert.equal(g.meaning(fast), 'pan');
  assert.equal(g.meaning(notch), 'pan');
  assert.equal(g.meaning(pinch), 'zoom');
});

test('before any choice, the first clear event sets the switch once', () => {
  const g = new WheelGestures(memory());
  const seen = [];
  g.onChange((d) => seen.push(d));
  assert.equal(g.meaning(fast), 'zoom', 'an event that proves nothing leaves the default');
  assert.equal(g.device, 'mouse');
  assert.equal(g.meaning(swipe), 'pan', 'a sideways swipe proves a trackpad');
  assert.deepEqual(seen, ['trackpad'], 'and the toolbar hears of it');
  assert.equal(g.meaning(notch), 'pan', 'after which it stays put');
});

test('the device is remembered, including choices saved by earlier versions', () => {
  const storage = memory();
  new WheelGestures(storage).choose('trackpad');
  assert.equal(new WheelGestures(storage).device, 'trackpad');
  storage.setItem(WheelGestures.KEY, 'pan');
  assert.equal(new WheelGestures(storage).device, 'trackpad');
  storage.setItem(WheelGestures.KEY, 'zoom');
  const g = new WheelGestures(storage);
  assert.equal(g.meaning(swipe), 'zoom', 'a remembered device is settled');
  const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  const b = new WheelGestures(blocked);
  b.choose('trackpad');
  assert.equal(b.device, 'trackpad');
});

test('what an event says about its device', () => {
  assert.equal(WheelGestures.evidence(ev({ deltaY: 3, deltaMode: 1 })), 'mouse', 'lines');
  assert.equal(WheelGestures.evidence(ev({ deltaX: 2 })), 'trackpad', 'sideways');
  assert.equal(WheelGestures.evidence(ev({ deltaX: 2, shiftKey: true })), null, 'Shift turned a wheel sideways');
  assert.equal(WheelGestures.evidence(notch), 'mouse', 'a notch');
  assert.equal(WheelGestures.evidence(ev({ deltaY: 7.25 })), 'trackpad', 'fractions');
  assert.equal(WheelGestures.evidence(ev({ deltaY: 40, wheelDeltaY: -120 })), 'trackpad', 'raw three times the scroll');
  assert.equal(WheelGestures.evidence(fast), null, 'a big whole step could be either');
  assert.deepEqual(WheelGestures.pixels(ev({ deltaX: 1, deltaY: 2, deltaMode: 1 })), { x: 16, y: 32 });
});
