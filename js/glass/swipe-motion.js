import { Matrix4, Quaternion, Vector3 } from './vendor/three.module.min.js';

const v=()=>new Vector3();
const impulse=v(),arm=v(),position=v(),scale=v(),worldPosition=v(),worldScale=v();
const orientation=new Quaternion(),worldRotation=new Quaternion(),spin=new Quaternion();
const world=new Matrix4(),parentInverse=new Matrix4(),local=new Matrix4();
const drag=1.65;
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*t*(10+t*(-15+6*t));};

export function createSwipeBody({mass=1,radius=.6,maxTravel=.72,maxAngle=.62,impactGain=1}={}) {
  return {mass,radius,maxTravel,maxAngle,impactGain,offset:v(),velocity:v(),angle:v(),angularVelocity:v(),
    frequency:4.95/Math.pow(mass,.13),active:false,age:0,coast:0,release:0,anchored:false,
    anchor:v(),anchorRotation:new Quaternion(),renderPosition:v(),renderRotation:new Quaternion(),rendered:false};
}

export function resetSwipe(body) {
  body.offset.setScalar(0);body.velocity.setScalar(0);
  body.angle.setScalar(0);body.angularVelocity.setScalar(0);
  body.age=body.coast=body.release=0;
  body.active=body.anchored=body.rendered=false;
}

// An edge strike starts from the actual collision pose. Strong hits spend a
// short interval flying in world space while their authored rail moves on.
export function kickSwipe(body,velocity,lever,pose) {
  const speed=velocity.length();
  if(!Number.isFinite(speed)||!Number.isFinite(lever.lengthSq())||speed<.0001)return false;
  const transfer=1+(body.impactGain-1)*smooth((speed-.18)/1.10);
  impulse.copy(velocity).multiplyScalar(.70*transfer/body.mass);
  const strength=smooth((impulse.length()-.12)/2.0);
  const wasFlying=body.active;
  if(!wasFlying&&pose){
    pose.decompose(body.anchor,body.anchorRotation,scale);
    body.anchored=true;
  } else if(wasFlying&&body.anchored&&body.rendered){
    // Rebase at the last *visible* pose to avoid jumping to the previous hit.
    // Keep the live linear and angular velocities for the additional impulse.
    body.anchor.copy(body.renderPosition).sub(body.offset);
    const angle=body.angle.length();
    if(angle>1e-8)spin.setFromAxisAngle(arm.copy(body.angle).multiplyScalar(1/angle),-angle);
    else spin.identity();
    body.anchorRotation.copy(body.renderRotation).premultiply(spin);
  }
  body.release=wasFlying&&body.anchored?1:strength;
  body.age=0;body.coast=.085+.36*strength;
  // The free-flight integral and the critical return bound the maximum
  // excursion. Limit initial speed here so a flying pane never hits a wall
  // in mid-air or suddenly loses its tangent at an arbitrary travel limit.
  const dragEnd=Math.exp(-drag*body.coast);
  const excursion=(1-dragEnd)/drag+dragEnd/(Math.E*body.frequency);
  body.velocity.add(impulse).clampLength(0,Math.max(.001,body.maxTravel-body.offset.length()*.75)/excursion);
  arm.copy(lever).clampLength(0,body.radius).cross(impulse);
  body.angularVelocity.addScaledVector(arm,1.42/Math.max(.0001,body.radius*body.radius))
    .clampLength(0,Math.max(.001,body.maxAngle-body.angle.length()*.75)/excursion);
  body.active=true;return true;
}

function recapture(x,v,w,t) {
  const d=Math.exp(-w*t);
  arm.copy(v).addScaledVector(x,w);
  x.addScaledVector(arm,t).multiplyScalar(d);
  v.addScaledVector(arm,-w*t).multiplyScalar(d);
}

// Integrate coast and return analytically, splitting a frame that crosses
// their join. Position and velocity are continuous and frame-rate independent.
export function stepSwipe(body,seconds) {
  if(!body.active||!(seconds>0))return body.active;
  const dt=Math.min(seconds,7),free=Math.min(dt,Math.max(0,body.coast-body.age));
  if(free>0){
    const d=Math.exp(-drag*free),distance=(1-d)/drag;
    body.offset.addScaledVector(body.velocity,distance);body.velocity.multiplyScalar(d);
    body.angle.addScaledVector(body.angularVelocity,distance);body.angularVelocity.multiplyScalar(d);
  }
  const follow=dt-free;
  if(follow>0){
    recapture(body.offset,body.velocity,body.frequency,follow);
    recapture(body.angle,body.angularVelocity,body.frequency,follow);
  }
  body.age+=dt;
  if(body.age>body.coast+.95&&body.offset.lengthSq()<1e-7&&body.angle.lengthSq()<3e-7&&
     body.velocity.lengthSq()<.000009&&body.angularVelocity.lengthSq()<.000016)resetSwipe(body);
  return body.active;
}

export function applySwipe(body,target) {
  if(!body.active)return;
  const matrix=target.isMatrix4;
  const parent=!matrix&&target.parent&&!target.parent.isScene?target.parent:null;
  if(matrix)world.copy(target);
  else {
    target.updateMatrix();world.copy(target.matrix);
    if(parent){parent.updateWorldMatrix(true,false);world.premultiply(parent.matrixWorld);}
  }
  world.decompose(worldPosition,worldRotation,worldScale);
  if(body.anchored){
    const weight=body.release*(1-smooth((body.age-body.coast)/.95));
    worldPosition.lerp(body.anchor,weight);
    worldRotation.slerp(body.anchorRotation,weight);
  }
  worldPosition.add(body.offset);
  const angle=body.angle.length();
  if(angle>1e-8)worldRotation.premultiply(spin.setFromAxisAngle(arm.copy(body.angle).multiplyScalar(1/angle),angle));
  body.renderPosition.copy(worldPosition);body.renderRotation.copy(worldRotation);body.rendered=true;
  world.compose(worldPosition,worldRotation,worldScale);
  if(matrix){target.copy(world);return;}
  if(parent)local.multiplyMatrices(parentInverse.copy(parent.matrixWorld).invert(),world);
  else local.copy(world);
  local.decompose(position,orientation,scale);
  target.position.copy(position);target.quaternion.copy(orientation);
}
