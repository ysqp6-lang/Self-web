import { Matrix4, Quaternion, Vector3 } from './vendor/three.module.min.js';

const scratch=new Vector3(), impulse=new Vector3(), arm=new Vector3();
const position=new Vector3(), orientation=new Quaternion(), scale=new Vector3();
const spin=new Quaternion(), parentRotation=new Quaternion(), inverseRotation=new Quaternion();
const inverseParent=new Matrix4();

// Positions and velocities are relative to the current authored pose, in
// world axes. Mass is relative, radius/translation are scene units, angles radians.
export function createSwipeBody({mass=1,radius=.6,maxTravel=.72,maxAngle=.62,impactGain=1}={}) {
  return {
    mass, radius, maxTravel, maxAngle, impactGain,
    offset:new Vector3(), velocity:new Vector3(), angle:new Vector3(), angularVelocity:new Vector3(),
    frequency:6.7 / Math.pow(mass,.15), active:false
  };
}

export function resetSwipe(body) {
  body.offset.set(0,0,0); body.velocity.set(0,0,0);
  body.angle.set(0,0,0); body.angularVelocity.set(0,0,0);
  body.active=false;
}

// The card supplies contact velocity in world units/s and a lever from the
// glass pivot to the contact point. A brush through the centre imparts little
// torque; the same strike on opposite cut edges turns the glass opposite ways.
export function kickSwipe(body,velocity,lever) {
  if(!Number.isFinite(velocity.lengthSq()) || !Number.isFinite(lever.lengthSq()) || velocity.lengthSq()<1e-8)return false;
  const speed=velocity.length();
  const t=Math.min(1,Math.max(0,(speed-.18)/1.10));
  const transfer=1+(body.impactGain-1)*t*t*(3-2*t);
  impulse.copy(velocity).multiplyScalar(.67*transfer/body.mass);
  body.velocity.add(impulse).clampLength(0,2.18*body.frequency*body.maxTravel);
  arm.copy(lever).clampLength(0,body.radius).cross(impulse);
  body.angularVelocity.addScaledVector(arm,1.38/(body.radius*body.radius))
    .clampLength(0,2.18*body.frequency*body.maxAngle);
  body.active=true;
  return true;
}

function advance(x,v,a,b,c,d,limit) {
  scratch.copy(x);
  x.multiplyScalar(a).addScaledVector(v,b);
  v.multiplyScalar(d).addScaledVector(scratch,c);
  if(x.lengthSq()>limit*limit){
    x.setLength(limit);
    const outward=x.dot(v)/(limit*limit);
    if(outward>0)v.addScaledVector(x,-outward);
  }
}

// Closed-form damped spring. A variable animation rate, a missed frame or a
// second contact mid-flight all start from the body's current displacement.
export function stepSwipe(body,seconds) {
  if(!body.active || !(seconds>0))return body.active;
  const t=Math.min(seconds,6), w=body.frequency, damping=.79*w, oscillation=Math.sqrt(w*w-damping*damping);
  const decay=Math.exp(-damping*t), cos=decay*Math.cos(oscillation*t);
  const b=decay*Math.sin(oscillation*t)/oscillation;
  const a=cos+damping*b,c=-w*w*b,d=cos-damping*b;
  advance(body.offset,body.velocity,a,b,c,d,body.maxTravel);
  advance(body.angle,body.angularVelocity,a,b,c,d,body.maxAngle);
  if(body.offset.lengthSq()<1e-7 && body.angle.lengthSq()<3e-7 &&
    body.velocity.lengthSq()<.000009 && body.angularVelocity.lengthSq()<.000016)resetSwipe(body);
  return body.active;
}

// The caller writes the orbit first. A cut-letter matrix is scene-local;
// a detachable corner is a child of a scaled and turning glass mesh.
export function applySwipe(body,target) {
  if(!body.active)return;
  let p=target.position,q=target.quaternion;
  if(target.isMatrix4){target.decompose(position,orientation,scale);p=position;q=orientation;}
  const a=body.angle.length();
  if(a>0)spin.setFromAxisAngle(scratch.copy(body.angle).multiplyScalar(1/a),a);
  else spin.identity();
  if(target.parent && !target.parent.isScene) {
    const parent=target.parent;
    parent.updateWorldMatrix(true,false);
    inverseParent.copy(parent.matrixWorld).invert();
    const e=inverseParent.elements, {x,y,z}=body.offset;
    p.x+=e[0]*x+e[4]*y+e[8]*z;
    p.y+=e[1]*x+e[5]*y+e[9]*z;
    p.z+=e[2]*x+e[6]*y+e[10]*z;
    parent.getWorldQuaternion(parentRotation);
    inverseRotation.copy(parentRotation).invert();
    spin.premultiply(inverseRotation).multiply(parentRotation);
  }else p.add(body.offset);
  q.premultiply(spin);
  if(target.isMatrix4)target.compose(p,q,scale);
}
