import test from 'node:test';
import assert from 'node:assert/strict';
import { EdgeRoute } from '../src/render/EdgeRoute.js';

test('bends become fractions along the centre line and sideways distances', () => {
  const r = EdgeRoute.segments({ x: 0, y: 0 }, { x: 100, y: 0 }, [{ x: 50, y: 10 }]);
  assert.deepEqual(r.weights, [0.5]);
  assert.equal(Math.abs(r.distances[0]), 10);
});

test('the same bend is on the opposite side when the line is reversed', () => {
  const a = EdgeRoute.segments({ x: 0, y: 0 }, { x: 100, y: 0 }, [{ x: 50, y: 10 }]);
  const b = EdgeRoute.segments({ x: 100, y: 0 }, { x: 0, y: 0 }, [{ x: 50, y: 10 }]);
  assert.equal(a.distances[0], -b.distances[0]);
});

test('coincident centres have no line to measure against', () => {
  assert.equal(EdgeRoute.segments({ x: 5, y: 5 }, { x: 5, y: 5 }, [{ x: 1, y: 1 }]), null);
});

test('an endpoint is the offset from the centre in pixels', () => {
  assert.equal(EdgeRoute.endpoint({ x: 10, y: 20 }, { x: 40, y: 15 }), '30px -5px');
});
