import { Matrix4, Quaternion, Vector3 } from './vendor/three.module.min.js';

// The area-weighted principal axis follows the material in the outline, even
// where a curve has many more sampled vertices than the straight cut beside it.
export function fitShardCollider(ring, center, vertices, start) {
  let area2=0, mx=0, my=0, xx=0, xy=0, yy=0;
  for(let i=0;i<ring.length;i++) {
    const a=ring[i], b=ring[(i+1)%ring.length];
    const x=a[0]-center.x, y=a[1]-center.y, u=b[0]-center.x, v=b[1]-center.y;
    const cross=x*v-u*y;
    area2+=cross;mx+=(x+u)*cross;my+=(y+v)*cross;
    xx+=(x*x+x*u+u*u)*cross;yy+=(y*y+y*v+v*v)*cross;
    xy+=(2*x*y+x*v+u*y+2*u*v)*cross;
  }
  const area=Math.max(Math.abs(area2)*.5,1e-7);
  if(Math.abs(area2)>1e-8){
    mx/=3*area2;my/=3*area2;
    xx=xx/(6*area2)-mx*mx;yy=yy/(6*area2)-my*my;xy=xy/(12*area2)-mx*my;
  }
  const angle=.5*Math.atan2(2*xy,xx-yy), dx=Math.cos(angle),dy=Math.sin(angle);
  let lo=Infinity,hi=-Infinity,left=Infinity,right=-Infinity,back=Infinity,front=-Infinity;
  for(let i=start;i<vertices.length;i+=3) {
    const x=vertices[i],y=vertices[i+1],z=vertices[i+2];
    const along=x*dx+y*dy,across=-x*dy+y*dx;
    lo=Math.min(lo,along);hi=Math.max(hi,along);
    left=Math.min(left,across);right=Math.max(right,across);
    back=Math.min(back,z);front=Math.max(front,z);
  }
  const length=hi-lo,width=right-left,depth=front-back;
  const mass=area*depth, z=(front+back)*.5;
  if(depth>length*1.2) {
    const r=Math.max(.004,(length+width)*.25);
    return {a:new Vector3(mx,my,back+r),b:new Vector3(mx,my,front-r),radius:r,depthRadius:r,mass};
  }
  const radius=Math.min(length*.49,width*.50,(width+area/Math.max(.001,length))*.29);
  // Intersect each end section with the actual skin, so a bent chip doesn't
  // inherit a diagonal segment centred on the empty corners of its box.
  function endPoint(at) {
    let min=Infinity,max=-Infinity;
    for(let j=0;j<ring.length;j++) {
      const a=ring[j],b=ring[(j+1)%ring.length];
      const ax=a[0]-center.x,ay=a[1]-center.y,bx=b[0]-center.x,by=b[1]-center.y;
      const t0=ax*dx+ay*dy,t1=bx*dx+by*dy;
      if((t0<=at)===(t1<=at)) continue;
      const f=(at-t0)/(t1-t0),s=-(ax+(bx-ax)*f)*dy+(ay+(by-ay)*f)*dx;
      min=Math.min(min,s);max=Math.max(max,s);
    }
    const v=min<=max ? (min+max)*.5 : (left+right)*.5;
    return new Vector3(at*dx-v*dy,at*dy+v*dx,z);
  }
  return {a:endPoint(lo+radius),b:endPoint(hi-radius),radius,depthRadius:depth*.5,mass};
}

// Time is measured in viewport heights, independent of wheel speed or frame
// rate. A random-access window warms up its own spring state; neighboring
// windows overlap and cross-fade so a deep link costs a bounded number of steps.
const HZ=32, DT=1/HZ, BLOCK=24, HISTORY=22, BLEND=5;
const clamp01=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{x=clamp01(x);return x*x*(3-2*x);};
const vector=()=>new Vector3();
function orientation(rotation,q) {
  const angle=rotation.length(), f=angle>1e-9?Math.sin(angle*.5)/angle:.5;
  return q.set(rotation.x*f,rotation.y*f,rotation.z*f,Math.cos(angle*.5));
}

function bodyFor(part) {
  return {part, offset:vector(),angle:vector(),velocity:vector(),spin:vector(),prevA:vector(),prevB:vector(),
    pivot:vector(),axis:vector(),start:vector(),end:vector(),normal:vector(),guideA:vector(),guideB:vector(),
    speedA:vector(),speedB:vector(),rotation:new Quaternion(),active:0};
}

export function createShardContacts(parts, sampleGuides) {
  const matrices=parts.map(()=>new Matrix4()), weights=new Float32Array(parts.length);
  const n=parts.length,stride=n*6, windows=new Map();
  const offsets=new Float32Array(stride);
  const u=vector(),v=vector(),w=vector(),normal=vector(),pointA=vector(),pointB=vector();
  const armA=vector(),armB=vector(),torqueA=vector(),torqueB=vector(),speed=vector(),other=vector(),cross=vector();
  const rot=vector(),q=new Quaternion(),turn=new Matrix4();
  let start=0,end=0,viewportHeight=1;

  function updateCapsule(b) {
    orientation(b.angle,b.rotation);
    b.start.copy(b.guideA).sub(b.pivot).applyQuaternion(b.rotation).add(b.pivot).add(b.offset);
    b.end.copy(b.guideB).sub(b.pivot).applyQuaternion(b.rotation).add(b.pivot).add(b.offset);
    b.normal.copy(b.axis).applyQuaternion(b.rotation);
  }

  function guide(tick, window) {
    weights.fill(0);
    sampleGuides(start+tick*viewportHeight/HZ,matrices,weights);
    for(let i=0;i<n;i++) {
      const b=window.bodies[i],c=b.part.collider,m=matrices[i],previous=b.active;
      // Adjacent cuts start as a single solid. Allow their seam to open first.
      b.active=smooth((weights[i]-.14)/.42);
      if(!b.active) {
        if(previous){b.offset.setScalar(0);b.velocity.setScalar(0);b.angle.setScalar(0);b.spin.setScalar(0);}
        continue;
      }
      b.pivot.setFromMatrixPosition(m);
      b.guideA.copy(c.a).applyMatrix4(m);b.guideB.copy(c.b).applyMatrix4(m);
      b.speedA.subVectors(b.guideA,b.prevA).multiplyScalar(previous?HZ:0);
      b.speedB.subVectors(b.guideB,b.prevB).multiplyScalar(previous?HZ:0);
      b.prevA.copy(b.guideA);b.prevB.copy(b.guideB);
      b.axis.setFromMatrixColumn(m,2);
      const sz=b.axis.length(),sx=u.setFromMatrixColumn(m,0).length(),sy=u.setFromMatrixColumn(m,1).length();
      b.axis.multiplyScalar(1/Math.max(sz,1e-9));
      b.radius=c.radius*Math.max(sx,sy);b.depth=c.depthRadius*sz;
      const segment=b.guideA.distanceTo(b.guideB),maxRadius=Math.max(b.radius,b.depth);
      b.bound=Math.max(b.guideA.distanceTo(b.pivot),b.guideB.distanceTo(b.pivot))+maxRadius;
      b.invMass=1/Math.max(.00035,c.mass*sx*sy*sz);
      b.invInertia=b.invMass/Math.max(.008,segment*segment/12+maxRadius*maxRadius*.5);
      b.limit=Math.min(.66,.18+.62*b.bound);
      b.velocity.addScaledVector(b.offset,-38*DT).multiplyScalar(.833);
      b.spin.addScaledVector(b.angle,-29*DT).multiplyScalar(.821);
      b.offset.addScaledVector(b.velocity,DT).clampLength(0,b.limit);
      b.angle.addScaledVector(b.spin,DT).clampLength(0,.62);
      updateCapsule(b);
    }
  }

  function resolve(a,b,i,j) {
    const reach=a.bound+b.bound;
    w.copy(a.pivot).add(a.offset).sub(b.pivot).sub(b.offset);
    if(w.lengthSq()>reach*reach) return;
    u.subVectors(a.end,a.start);v.subVectors(b.end,b.start);w.subVectors(a.start,b.start);
    const aa=u.lengthSq(),bb=v.lengthSq(),uv=u.dot(v),uw=u.dot(w),vw=v.dot(w);
    let s=0,t=0;
    if(aa<=1e-10) t=bb>1e-10?clamp01(vw/bb):0;
    else if(bb<=1e-10) s=clamp01(-uw/aa);
    else {
      const det=aa*bb-uv*uv;
      if(det>1e-8*aa*bb) s=clamp01((uv*vw-bb*uw)/det);
      else {
        const p0=-uw/aa,p1=(uv-uw)/aa;
        s=clamp01((Math.max(0,Math.min(p0,p1))+Math.min(1,Math.max(p0,p1)))*.5);
      }
      t=(uv*s+vw)/bb;
      if(t<0){t=0;s=clamp01(-uw/aa);}
      else if(t>1){t=1;s=clamp01((uv-uw)/aa);}
    }
    pointA.copy(a.start).addScaledVector(u,s);pointB.copy(b.start).addScaledVector(v,t);
    normal.subVectors(pointA,pointB);
    const d=normal.length();
    if(d>1e-7) normal.multiplyScalar(1/d);
    else {
      // For crossing axes choose their common normal, oriented toward the
      // previous separation. Collinear contact uses the incoming velocity.
      normal.crossVectors(u,v);
      speed.copy(b.speedA).lerp(b.speedB,t).sub(other.copy(a.speedA).lerp(a.speedB,s));
      if(normal.lengthSq()>1e-9) {
        if(normal.dot(speed)<0) normal.negate();
      } else {
        normal.copy(speed);
        if(aa>1e-8) normal.addScaledVector(u,-normal.dot(u)/aa);
        if(normal.lengthSq()<1e-9) {
          normal.subVectors(a.pivot,b.pivot).add(a.offset).sub(b.offset);
          if(aa>1e-8) normal.addScaledVector(u,-normal.dot(u)/aa);
          if(normal.lengthSq()<1e-9) normal.set(Math.cos(i+j),Math.sin(i+j),.35);
        }
      }
      normal.normalize();
    }
    // Flat plates have a much shorter reach along their thickness direction.
    const za=a.normal.dot(normal),zb=b.normal.dot(normal);
    const ra=Math.hypot(a.radius*Math.sqrt(Math.max(0,1-za*za)),a.depth*za);
    const rb=Math.hypot(b.radius*Math.sqrt(Math.max(0,1-zb*zb)),b.depth*zb);
    const depth=ra+rb-d;
    if(depth<=.001) return;
    const strength=Math.min(a.active,b.active),ma=a.invMass,mb=b.invMass;
    armA.copy(pointA).addScaledVector(normal,-ra).sub(a.pivot).sub(a.offset);
    armB.copy(pointB).addScaledVector(normal,rb).sub(b.pivot).sub(b.offset);
    torqueA.crossVectors(armA,normal);torqueB.crossVectors(armB,normal);
    speed.copy(a.speedA).lerp(a.speedB,s).add(a.velocity).add(cross.crossVectors(a.spin,armA));
    other.copy(b.speedA).lerp(b.speedB,t).add(b.velocity).add(cross.crossVectors(b.spin,armB));
    const vn=speed.sub(other).dot(normal);
    const effective=ma+mb+a.invInertia*torqueA.lengthSq()+b.invInertia*torqueB.lengthSq();
    const impulse=strength*(Math.min(6,Math.max(0,-vn))*1.24+Math.min(1.5,depth*3))/effective;
    a.velocity.addScaledVector(normal, impulse*ma).clampLength(0,7*a.limit);
    b.velocity.addScaledVector(normal,-impulse*mb).clampLength(0,7*b.limit);
    a.spin.addScaledVector(torqueA,impulse*a.invInertia).clampLength(0,4.2);
    b.spin.addScaledVector(torqueB,-impulse*b.invInertia).clampLength(0,4.2);
    const separate=strength*(depth-.001)*.72/effective;
    a.offset.addScaledVector(normal,separate*ma).clampLength(0,a.limit);
    b.offset.addScaledVector(normal,-separate*mb).clampLength(0,b.limit);
    a.angle.addScaledVector(torqueA,separate*a.invInertia).clampLength(0,.62);
    b.angle.addScaledVector(torqueB,-separate*b.invInertia).clampLength(0,.62);
    updateCapsule(a);updateCapsule(b);
  }

  function windowAt(index,tick) {
    let entry=windows.get(index);
    const base=index*BLOCK;
    if(!entry) {
      entry={tick:Math.max(0,base-HISTORY)-1,bodies:parts.map(bodyFor),frames:new Float32Array((BLOCK+BLEND+1)*stride)};
      windows.set(index,entry);
    }
    while(entry.tick<tick) {
      const step=++entry.tick;guide(step,entry);
      for(let i=0;i<n;i++) if(entry.bodies[i].active)
        for(let j=i+1;j<n;j++) if(entry.bodies[j].active) resolve(entry.bodies[i],entry.bodies[j],i,j);
      if(step<base) continue;
      let k=(step-base)*stride;
      for(const b of entry.bodies) {
        b.offset.toArray(entry.frames,k);b.angle.toArray(entry.frames,k+3);k+=6;
      }
      if(step===base+BLOCK+BLEND) entry.bodies=null;
    }
    return entry.frames;
  }

  function readWindow(index,lo,frac,weight) {
    const frames=windowAt(index,lo+1),a=(lo-index*BLOCK)*stride;
    for(let i=0;i<stride;i++) {
      const left=frames[a+i];
      offsets[i]+=(left+(frames[a+stride+i]-left)*frac)*weight;
    }
  }

  return {
    reset(settings) {
      ({start,end,viewportHeight}=settings);windows.clear();
    },
    apply(scroll) {
      if(scroll<=start || scroll>end || !(viewportHeight>0) || !n) return;
      const time=(scroll-start)/viewportHeight*HZ,lo=Math.floor(time),index=Math.floor(lo/BLOCK);
      const blend=index===0?1:smooth((time-index*BLOCK)/BLEND);
      offsets.fill(0);
      if(blend<1) readWindow(index-1,lo,time-lo,1-blend);
      if(blend>0) readWindow(index,lo,time-lo,blend);
      for(let i=0;i<n;i++) {
        const k=i*6,m=parts[i].matrix,e=m.elements;
        const x=e[12]+offsets[k],y=e[13]+offsets[k+1],z=e[14]+offsets[k+2];
        rot.fromArray(offsets,k+3);
        if(rot.lengthSq()>1e-12) m.premultiply(turn.makeRotationFromQuaternion(orientation(rot,q)));
        m.setPosition(x,y,z);
      }
    }
  };
}
