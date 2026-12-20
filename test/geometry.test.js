const test = require('node:test');
const assert = require('node:assert/strict');
const { snapBounds, ensureVisible, barBounds } = require('../lib/geometry');

const WA = { x: 0, y: 0, width: 1920, height: 1040 };
const SIZE = { width: 340, height: 580 };

test('snapBounds snaps to near edges only', () => {
  assert.deepEqual(snapBounds({ x: 10, y: 470, width: 340, height: 580 }, WA, 16), { x: 0, y: 460, width: 340, height: 580 });
  assert.deepEqual(snapBounds({ x: 1570, y: 12, width: 340, height: 580 }, WA, 16), { x: 1580, y: 0, width: 340, height: 580 });
  assert.deepEqual(snapBounds({ x: 100, y: 100, width: 340, height: 580 }, WA, 16), { x: 100, y: 100, width: 340, height: 580 });
});

test('ensureVisible keeps visible bounds, including on a second monitor', () => {
  const b = { x: 100, y: 100, width: 340, height: 580 };
  assert.deepEqual(ensureVisible(b, [WA], SIZE), b);
  const second = { x: 1920, y: 0, width: 1920, height: 1040 };
  const b2 = { x: 2500, y: 50, width: 340, height: 580 };
  assert.deepEqual(ensureVisible(b2, [WA, second], SIZE), b2);
});

test('ensureVisible moves off-screen or missing bounds to the right side of the primary work area', () => {
  assert.deepEqual(ensureVisible({ x: 5000, y: 100, width: 340, height: 580 }, [WA], SIZE), { x: 1556, y: 24, width: 340, height: 580 });
  assert.deepEqual(ensureVisible(null, [WA], SIZE), { x: 1556, y: 24, width: 340, height: 580 });
});

test('barBounds keeps the bar at the edge nearer the screen edge', () => {
  assert.deepEqual(barBounds({ x: 1500, y: 24, width: 340, height: 580 }, WA, 40), { x: 1500, y: 24, width: 340, height: 40 });
  assert.deepEqual(barBounds({ x: 10, y: 440, width: 340, height: 580 }, WA, 40), { x: 10, y: 980, width: 340, height: 40 });
});
