import assert from 'node:assert/strict';
import test from 'node:test';

import { screenPointForMotion } from '../public/visual-math.js';

const origin = { x: 2, y: -9.8 };
const width = 1_000;
const height = 800;
const center = screenPointForMotion(origin.x, origin.y, origin, width, height);

test('the first reading centers the brush', () => {
  assert.deepEqual(center, { x: width / 2, y: height / 2 });
});

test('moving the phone right paints to the right', () => {
  const point = screenPointForMotion(
    origin.x + 2,
    origin.y,
    origin,
    width,
    height,
  );

  assert.ok(point.x > center.x);
  assert.equal(point.y, center.y);
});

test('moving the phone up paints upward', () => {
  const point = screenPointForMotion(
    origin.x,
    origin.y + 2,
    origin,
    width,
    height,
  );

  assert.equal(point.x, center.x);
  assert.ok(point.y < center.y);
});

test('moving the phone down paints downward', () => {
  const point = screenPointForMotion(
    origin.x,
    origin.y - 2,
    origin,
    width,
    height,
  );

  assert.equal(point.x, center.x);
  assert.ok(point.y > center.y);
});

test('calibration spreads the range across most of the canvas', () => {
  const calibration = {
    minX: -2,
    maxX: 2,
    minY: 7,
    maxY: 11,
    invertX: false,
    invertY: false,
  };

  const left = screenPointForMotion(-2, 9, origin, width, height, calibration);
  const right = screenPointForMotion(2, 9, origin, width, height, calibration);
  const down = screenPointForMotion(0, 7, origin, width, height, calibration);
  const up = screenPointForMotion(0, 11, origin, width, height, calibration);

  assert.equal(left.x, width * 0.05);
  assert.equal(right.x, width * 0.95);
  assert.equal(down.y, height * 0.95);
  assert.equal(up.y, height * 0.05);
});

test('calibration can invert X without changing the range', () => {
  const calibration = {
    minX: -2,
    maxX: 2,
    minY: 7,
    maxY: 11,
    invertX: true,
    invertY: false,
  };

  const point = screenPointForMotion(
    -2,
    9,
    origin,
    width,
    height,
    calibration,
  );

  assert.equal(point.x, width * 0.95);
});