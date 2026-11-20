// Run with node tools/check-card-paddle.mjs.
import assert from 'node:assert/strict';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Vector3 } from '../js/glass/vendor/three.module.min.js';
import { createPaddleContacts } from '../js/glass/paddle-contacts.js';
import { applySwipe, createSwipeBody, kickSwipe, stepSwipe } from '../js/glass/swipe-motion.js';

const impulse = new Vector3(6, .2, -.4);
const corner = new Vector3(0, .5, 0);
const zero = new Vector3();
function tapped(scale, mass = 1, lever = corner) {
  const body = createSwipeBody({mass, radius: .65, maxTravel: 1, maxAngle: .8});
  assert.ok(kickSwipe(body, impulse.clone().multiplyScalar(scale), lever));
  return body;
}
const light = tapped(1), slow = tapped(.22), heavy = tapped(1, 2);
for (const body of [light, slow, heavy]) stepSwipe(body, .11);
assert.ok(light.offset.length() > 3 * slow.offset.length(), 'Fast stroke travels farther');
assert.ok(light.offset.length() > heavy.offset.length(), 'Heavy glass yields less');
const opposite = tapped(1, 1, corner.clone().negate());
stepSwipe(opposite, .11);
assert.ok(light.angle.dot(opposite.angle) < 0, 'Opposite edges spin in opposite directions');
const centre = tapped(1, 1, zero);
stepSwipe(centre, .11);
assert.equal(centre.angle.length(), 0);
const highRate = tapped(1), lowRate = tapped(1);
for (let n = 0; n < 18; n++) stepSwipe(highRate, 1 / 144);
for (let n = 0; n < 3; n++) stepSwipe(lowRate, 1 / 24);
assert.ok(highRate.offset.distanceTo(lowRate.offset) < 1e-6, 'Consistent response across render rates');

const authored = new Matrix4().makeTranslation(2, -.5, 1);
const pose = authored.clone();
applySwipe(light, pose);
assert.ok(!pose.equals(authored), 'Impact visibly moves the object off its rail');
for (let n = 0; n < 360; n++) stepSwipe(light, 1 / 60);
assert.equal(light.active, false);
pose.copy(authored);
applySwipe(light, pose);
assert.ok(pose.equals(authored), 'Sleeping glass returns exactly to its authored rail');
console.log('Paddle impulse speed, mass, lever, frame rate and return to orbit passed.');

// Move a finite card entirely past a thin pane in one frame. Although the two
// endpoint poses are clear, their paths must collide in both directions.
function sweep(from, to, paneDepth, scrollDelta, frameMs = 1000 / 60) {
  const card = new Group();
  card.userData.stockGeometry = new BoxGeometry(1, .72, .025);
  const piece = {mesh: new Mesh(new BoxGeometry(.18, .62, .09))};
  piece.mesh.position.z = paneDepth;
  const shards = {geometry: new BufferGeometry(), visible: false};
  shards.geometry.setAttribute('piece', new Float32BufferAttribute([], 1));
  const hits = [];
  const sensor = createPaddleContacts({works: [{mesh: card}], parts: [], shards, onHit: hit => hits.push(hit)});
  function sample(x, y, ms) {
    card.position.x = x;
    card.updateMatrixWorld();
    sensor.begin(y, ms);
    sensor.pane(piece);
    sensor.end();
  }
  sample(from, 85, 200);
  assert.equal(hits.length, 0, 'Starting or jumping to a pose cannot impart velocity');
  sample(to, 85 + scrollDelta, 200 + frameMs);
  return hits;
}
const forwards = sweep(-2, 2, 0, 100);
const backwards = sweep(2, -2, 0, -100);
assert.equal(forwards.length, 1, 'Swept contact even when both endpoints miss');
assert.equal(backwards.length, 1);
assert.ok(forwards[0].velocity.x > 0 && backwards[0].velocity.x < 0);
assert.equal(sweep(-2, 2, 1.2, 100).length, 0, 'A distant pane can overlap on screen');
assert.equal(sweep(-2, 2, 0, 0).length, 0, 'Mouse tilt alone cannot bat a pane');
assert.ok(sweep(-2, 2, 0, 100, 40)[0].velocity.x < forwards[0].velocity.x);
console.log('Swept card contact, direction, rate, depth and stationary scroll passed.');
