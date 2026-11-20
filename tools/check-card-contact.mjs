// Run with node tools/check-card-contact.mjs after changing card or shard motion.
import assert from 'node:assert/strict';
import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Vector3 } from '../js/glass/vendor/three.module.min.js';
import { createCardShardContact } from '../js/glass/card-shard-contact.js';

const mesh=new Group();
mesh.userData.stockGeometry=new BoxGeometry(2.2,1.65,.032);
mesh.updateMatrixWorld();
const cardBounds=new Box3().setFromBufferAttribute(mesh.userData.stockGeometry.attributes.position);
const shape=new BoxGeometry(.24,.18,.12).toNonIndexed().attributes.position;
const geometry=new BufferGeometry();
geometry.setAttribute('position',new Float32BufferAttribute([...shape.array,...shape.array],3));
geometry.setAttribute('piece',new Float32BufferAttribute([...Array(shape.count).fill(0),...Array(shape.count).fill(1)],1));
const cutBounds=new Box3().setFromBufferAttribute(shape);
const parts=[{cutBounds,matrix:new Matrix4()},{cutBounds,matrix:new Matrix4()}];
const clear=createCardShardContact(parts,[{mesh}],{geometry,matrixWorld:new Matrix4()});
const active=new Float32Array([1,1]),far=new Matrix4(),local=new Matrix4();
function frame(x,z){
  parts[0].matrix.makeTranslation(x,.25,z);
  far.makeTranslation(x,.25,3.65);parts[1].matrix.copy(far);
  clear(active,1/60);
  assert.ok(parts[1].matrix.equals(far),'Unrelated depth layers retain their orbit');
  local.copy(mesh.matrixWorld).invert().multiply(parts[0].matrix);
  assert.ok(!cutBounds.clone().applyMatrix4(local).intersectsBox(cardBounds),'Actual solids intersect');
  return new Vector3().setFromMatrixPosition(parts[0].matrix);
}

assert.equal(frame(0,.082).z,.082,'No response in the gap before contact');
assert.equal(frame(.35,.082).x,.35,'A card back cannot repel a distant passing chip');
let z=.072;
const first=frame(0,z);
assert.ok(first.z>.076&&first.z<.08,'First physical contact produces a small outward correction');
for(let n=1;n<=38;n++){
  z-=.003;
  const actual=frame(0,z);
  assert.ok(actual.z>.075,'A closing chip stays on the same face of the card');
}
const resting=frame(0,z);
for(let n=0;n<90;n++)assert.ok(frame(0,z).distanceTo(resting)<.002,'Resting contact is stable');
const released=frame(1.5,z);
assert.ok(released.z>z,'Separation is continuous when the moving card clears the chip');
let prior=released;
for(let i=0;i<120;i++){
  const next=frame(1.5,z);
  assert.ok(Math.abs(next.z-z)<=Math.abs(prior.z-z)+1e-8,'Release settles without oscillation');
  prior=next;
}
assert.equal(prior.z,z);
clear.reset();
for(const hover of [-.14,.14]){
  mesh.rotation.y=hover;mesh.updateMatrixWorld();
  frame(0,.05);clear.reset();
}
console.log('Contact-only shard clearance, sustained contact, smooth release and reset passed.');
