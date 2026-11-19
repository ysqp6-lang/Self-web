import * as T from './vendor/three.module.min.js';

// A convex support interval can prove separation even for a notched sheet.
// First test its eight enclosing corners, then consult its actual vertices
// only when a card is close enough for the two coarse boxes to meet.
function body(geometry) {
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox, corners=[];
  for(const x of [min.x,max.x]) for(const y of [min.y,max.y]) for(const z of [min.z,max.z])
    corners.push(new T.Vector3(x,y,z));
  return {geometry,corners};
}

const cards=new WeakMap();
function physicalCard(mesh) {
  if(!cards.has(mesh)) cards.set(mesh,body(mesh.userData.stockGeometry));
  return cards.get(mesh);
}

function support(shape,matrix,axis,minimum,exact) {
  const e=matrix.elements,s=minimum?-1:1;
  const x=s*(axis.x*e[0]+axis.y*e[1]+axis.z*e[2]);
  const y=s*(axis.x*e[4]+axis.y*e[5]+axis.z*e[6]);
  const z=s*(axis.x*e[8]+axis.y*e[9]+axis.z*e[10]);
  let furthest=-Infinity;
  if(exact) {
    const a=shape.geometry.attributes.position.array;
    for(let i=0;i<a.length;i+=3)furthest=Math.max(furthest,x*a[i]+y*a[i+1]+z*a[i+2]);
  }else{
    for(const p of shape.corners)furthest=Math.max(furthest,x*p.x+y*p.y+z*p.z);
  }
  return s*furthest+axis.x*e[12]+axis.y*e[13]+axis.z*e[14];
}

const smooth=(t,lo,hi)=>T.MathUtils.smoothstep(t,lo,hi);

// The returning lens grazes alternate edges of every third card. Aim its
// actual shoulder at a point along the edge of the unhovered card. The live
// contact below is free to respond differently when the viewer banks it.
export function createLensPass(lens,mobile,orientAt) {
  const anchor=new T.Vector3(),normal=new T.Vector3(),extreme=new T.Vector3();
  const point=new T.Vector3(),relative=new T.Matrix4();
  const pass={card:null,side:0};
  const pos=lens.geometry.attributes.position, tips=[];
  // Choose one real vertex per pass, so a change of viewing angle cannot switch
  // the attachment point from one end of an almost-flat shoulder to the other.
  for(const [raw,upper] of [[.19,true],[3.19,false]]) {
    const orientation=new T.Euler();
    orientAt(orientation,raw);
    relative.makeRotationFromEuler(orientation);
    let least=Infinity,index=0;
    for(let n=0;n<pos.count;n++){
      point.fromBufferAttribute(pos,n).applyMatrix4(relative);
      const h=upper?point.x:-point.x;
      if(h<least){least=h;index=n;}
    }
    tips.push(new T.Vector3().fromBufferAttribute(pos,index));
  }
  return (works,clock)=>{
    const i=Math.round(clock);
    if(!works || i<0 || i%3!==0 || !works[i]?.mesh.visible)return null;
    const t=clock-i,enter=smooth(t,-.28,.135),leave=1-smooth(t,.245,.46);
    const blend=enter*leave;
    if(blend<=0)return null;
    const work=works[i],upper=i%2===0,rest=work.restMatrix || work.mesh.matrixWorld;
    pass.card=work.mesh;pass.side=upper?1:-1;
    // Upper pieces brush the right edge, lower pieces brush the left edge
    // above the caption. Both contacts leave the artwork centre clear.
    normal.set(upper?1:-1,0,0).transformDirection(rest);
    anchor.set(upper?.5:-.5,upper?.14-.20*t:-.26+.12*t,0).applyMatrix4(rest);
    relative.makeRotationFromQuaternion(lens.quaternion);
    relative.scale(lens.scale);
    extreme.copy(tips[upper?0:1]).applyMatrix4(relative);
    const amount=(mobile?.064:.125)*Math.sin(Math.PI*smooth(t,.105,.275));
    const standOff=(mobile?.10:.16)*(1-smooth(t,-.11,.125))
      +(mobile?.19:.34)*smooth(t,.23,.34);
    anchor.sub(extreme).addScaledVector(normal,standOff-amount);
    lens.position.lerp(anchor,blend);
    lens.position.z+=(mobile?.33:.57)*4*leave*(1-leave);
    return t<.30?pass:null;
  };
}

export function createPaneGuard(mesh) {
  const shells=[mesh,...mesh.children].map(part=>({part,shape:body(part.geometry)}));
  const cardAxes=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
  const paneAxes=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
  const axes=Array.from({length:16},()=>new T.Vector3());
  const delta=new T.Vector3(), direction=new T.Vector3();
  const inFront=new T.Vector3();
  let bestGap=0, chosen=0;
  function separation(card,shape,axis,exact) {
    let paneMin=Infinity;
    for(const shell of shells)
      paneMin=Math.min(paneMin,support(shell.shape,shell.part.matrixWorld,axis,true,exact));
    return paneMin-support(shape,card.matrixWorld,axis,false,exact);
  }
  function gaps(card,shape,exact,margin) {
    bestGap=-Infinity;
    for(let i=0;i<axes.length;i++) {
      if(axes[i].lengthSq()<.5)continue;
      const gap=separation(card,shape,axes[i],exact);
      if(gap>bestGap){bestGap=gap;chosen=i;}
      if(gap>=margin)return false;
    }
    return true;
  }
  function forwardClearance(card,shape,exact,margin) {
    let travel=Infinity;
    for(const axis of axes) {
      const alignment=axis.dot(inFront);
      if(alignment<.001)continue;
      const gap=separation(card,shape,axis,exact);
      travel=Math.min(travel,(margin-gap)/alignment);
      if(travel<=0)break;
    }
    return travel;
  }
  return (works,pass)=>{
    if(!works)return;
    // Both the detached-looking cut and its mother remain a single rigid
    // contact layer against a passing card, using the cut's actual local pose.
    mesh.updateMatrixWorld();
    mesh.matrixWorld.extractBasis(...paneAxes);paneAxes.forEach(v=>v.normalize());
    for(const {mesh:card} of works){
      if(!card.visible)continue;
      const m=card.matrixWorld.elements;
      const cardRadius=.51*Math.hypot(card.scale.x,card.scale.y);
      const sphere=mesh.geometry.boundingSphere;
      const paneRadius=(sphere.radius+sphere.center.length())*mesh.scale.x;
      delta.set(mesh.position.x-m[12],mesh.position.y-m[13],mesh.position.z-m[14]);
      if(delta.lengthSq()>(cardRadius+paneRadius+.035)**2)continue;
      const shape=physicalCard(card);
      card.matrixWorld.extractBasis(...cardAxes);cardAxes.forEach(v=>v.normalize());
      // The local face normals, edge cross products and centre direction give
      // a stable direction in which to clear the turned card's finite solid.
      for(let i=0;i<3;i++){axes[i].copy(cardAxes[2-i]);axes[i+3].copy(paneAxes[2-i]);}
      let n=6;
      for(const a of cardAxes)for(const b of paneAxes)axes[n++].crossVectors(a,b).normalize();
      axes[15].copy(delta).normalize();
      const margin=.008*mesh.scale.x;
      if(pass && card===pass.card){
        // Choose the outgoing edge as the continuous separating side. The
        // other contact axes reject a card that clears the lens in depth.
        for(const a of axes)if(a.dot(delta)<0)a.negate();
        if(!gaps(card,shape,false,margin) || !gaps(card,shape,true,margin))continue;
        inFront.copy(cardAxes[0]).multiplyScalar(pass.side);
        for(const a of axes)if(a.dot(inFront)<0)a.negate();
        const pressure=forwardClearance(card,shape,true,margin);
        if(pressure<=0)continue;
        const lever=pass.side;
        mesh.rotateY(lever*.55*Math.atan(pressure*3));
        mesh.rotateZ(lever*.19*Math.atan(pressure*2));
        mesh.updateMatrixWorld();
        const move=forwardClearance(card,shape,true,margin);
        if(move>0)mesh.position.addScaledVector(inFront,move);
        mesh.updateMatrixWorld();
        continue;
      }
      for(const a of axes)if(a.dot(delta)<0)a.negate();
      if(!gaps(card,shape,false,margin) || !gaps(card,shape,true,margin))continue;
      direction.copy(axes[chosen]);
      const clearance=separation(card,shape,direction,true);
      if(clearance<margin)mesh.position.addScaledVector(direction,margin-clearance);
      mesh.updateMatrixWorld();
    }
  };
}
