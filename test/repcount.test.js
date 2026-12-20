import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepCounter, angle, elbowAngle, supportsCv } from '../shared/repcount.js';

// Builds a 33-point pose whose arms bend to `deg` at the elbow.
function pose(deg, { noseY = 0.3, wristAboveHead = false, visibility = 0.9 } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility }));
  const arm = (s, e, w, dx) => {
    lm[s] = { x: 0.5 + dx, y: 0.4, visibility };
    lm[e] = { x: 0.5 + dx, y: 0.55, visibility };
    const r = ((180 - deg) * Math.PI) / 180; // rotate the elbow→shoulder line by (180 - deg)
    const v = [0, 0.15];
    const rot = [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)];
    lm[w] = { x: lm[e].x + rot[0], y: lm[e].y + rot[1], visibility };
    if (wristAboveHead) lm[w] = { ...lm[w], y: noseY + 0.05 };
  };
  arm(11, 13, 15, -0.1);
  arm(12, 14, 16, 0.1);
  lm[0] = { x: 0.5, y: noseY, visibility };
  return lm;
}

function run(counter, frames) {
  let t = 0;
  let s;
  for (const f of frames) {
    t += 120;
    s = counter.update(f, t);
  }
  return s;
}

const repeat = (n, seq) => Array.from({ length: n }, () => seq).flat();

test('angle measures the bend at the middle point', () => {
  assert.equal(Math.round(angle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 90);
  assert.equal(Math.round(angle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 180);
  assert.equal(Math.round(elbowAngle(pose(90))), 90);
  assert.equal(Math.round(elbowAngle(pose(170))), 170);
});

test('only push-ups and pull-ups get camera counting', () => {
  assert.ok(supportsCv('pushups'));
  assert.ok(supportsCv('pullups'));
  assert.ok(!supportsCv('burpees'));
  assert.throws(() => createRepCounter('squats'));
});

test('push-ups count each full rep down and back up', () => {
  const c = createRepCounter('pushups');
  const rep = [pose(170), pose(170), pose(130), pose(85), pose(80), pose(85), pose(130), pose(170), pose(172)];
  assert.equal(run(c, repeat(5, rep)).count, 5);
});

test('half push-ups do not count', () => {
  const c = createRepCounter('pushups');
  const half = [pose(170), pose(170), pose(140), pose(120), pose(125), pose(150), pose(170), pose(170)];
  assert.equal(run(c, repeat(4, half)).count, 0);
});

test('starting at the bottom does not count a free rep', () => {
  const c = createRepCounter('pushups');
  const s = run(c, [pose(80), pose(80), pose(80), pose(170), pose(170)]);
  assert.equal(s.count, 0);
});

test('a hidden arm is ignored rather than guessed', () => {
  const c = createRepCounter('pushups');
  const s = c.update(pose(80, { visibility: 0.1 }), 100);
  assert.equal(s.tracking, false);
  assert.equal(s.count, 0);
  assert.equal(c.update([], 200).tracking, false);
});

test('jitter faster than a real rep is not counted twice', () => {
  const c = createRepCounter('pushups');
  let t = 0;
  const step = (deg) => c.update(pose(deg), (t += 40));
  [170, 170, 80, 80, 80, 170, 170, 80, 80, 80, 170, 170].forEach(step);
  assert.equal(c.count, 1);
});

test('pull-ups count when the chin gets over the hands, once per hang', () => {
  const c = createRepCounter('pullups');
  const hang = pose(170, { noseY: 0.3 });
  const top = pose(70, { noseY: 0.2, wristAboveHead: true });
  const rep = [hang, hang, pose(130), top, top, top, pose(130), hang, hang];
  assert.equal(run(c, repeat(3, rep)).count, 3);
});

test('a pull-up without the chin over the bar does not count', () => {
  const c = createRepCounter('pullups');
  const hang = pose(170, { noseY: 0.3 });
  const short = pose(100, { noseY: 0.8 }); // bent arms but head well below the hands
  assert.equal(run(c, repeat(3, [hang, hang, short, short, hang])).count, 0);
});
