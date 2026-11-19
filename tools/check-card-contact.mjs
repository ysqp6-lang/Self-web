// Run with node tools/check-card-contact.mjs after changing card or shard motion.
import assert from 'node:assert/strict';
import { Box3, BoxGeometry, Group, Matrix4, Object3D, Vector3 } from '../js/glass/vendor/three.module.min.js';
import { createCardShardContact } from '../js/glass/card-shard-contact.js';

const mesh = new Group();
mesh.userData.stockGeometry = new BoxGeometry(2.2, 1.65, .032);
const cardBounds = new Box3().setFromBufferAttribute(mesh.userData.stockGeometry.attributes.position);
const camera = new Object3D();
camera.position.z = 12;
const cutBounds = new Box3(new Vector3(-.12, -.09, -.06), new Vector3(.12, .09, .06));
const parts = [0, 1].map(id => ({ id, radial: id * 2.4, cutBounds, matrix: new Matrix4() }));
const extent = { start: 0, end: 600, viewportHeight: 300 };

function cardAt(scroll, pose, hover = 0) {
  pose.visible = true;
  pose.rotation.set(.12 * Math.sin(scroll / 150), (scroll - 300) / 155 + hover, .11);
  pose.updateMatrix();
}
function shardAt(scroll, i, pose) {
  // Both chips cross the silhouette; only the first crosses the card's depth.
  pose.makeTranslation((scroll - 300) / 115, .25, i ? 3.65 : .06);
}
const clear = createCardShardContact(parts, [{mesh}], camera, {
  sampleCards(scroll, poses) { cardAt(scroll, poses[0]); },
  sampleShards(scroll, matrices, release) {
    matrices.forEach((matrix, i) => shardAt(scroll, i, matrix));
    release.fill(1);
  }
});
const active = new Float32Array([1, 1]), original = new Matrix4(), local = new Matrix4();
function frame(scroll, hover) {
  cardAt(scroll, mesh, hover);
  mesh.updateMatrixWorld();
  for (const p of parts) shardAt(scroll, p.id, p.matrix);
  original.copy(parts[1].matrix);
  clear(active, scroll);
  assert.deepEqual(parts[1].matrix.elements, original.elements, 'A distant chip moved on screen overlap');
  const first = parts[0].matrix;
  local.copy(mesh.matrixWorld).invert().multiply(first);
  assert.ok(!cutBounds.clone().applyMatrix4(local).intersectsBox(cardBounds), 'Card intersects chip at ' + scroll);
  return first.toArray();
}
for (const hover of [0, -.10, .10]) {
  clear.reset(extent);
  const samples = new Map();
  for (let y = 0; y <= extent.end; y += 2) samples.set(y, frame(y, hover));
  assert.notDeepEqual(samples.get(300), new Matrix4().makeTranslation(0,.25,.06).toArray());
  for (let y = extent.end; y >= 0; y -= 2) assert.deepEqual(frame(y, hover), samples.get(y));
  clear.reset(extent);
  for (const y of [542, 118, 300, 2]) assert.deepEqual(frame(y, hover), samples.get(y));
}
console.log('Card clearance, depth-separated pass, reverse scroll and seek passed.');
