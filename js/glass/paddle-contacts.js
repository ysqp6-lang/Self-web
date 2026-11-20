import { Box3, Matrix4, Quaternion, Ray, Vector2, Vector3 } from './vendor/three.module.min.js';

import { convexOutline } from '../cards/back-clearance.js';

const vec=()=>new Vector3();
const isNear=1e-7;
const blockSize=48;

// The inside rim is common to both printed faces. Its prism lies inside the
// real bevel, including at all four rounded corners.
const stockCache=new WeakMap(),surfaceCache=new WeakMap();
function stock(shape) {
  if(stockCache.has(shape))return stockCache.get(shape);
  const p=shape.getAttribute('position');
  if(!shape.boundingBox)shape.computeBoundingBox();
  const b=shape.boundingBox,points=[];
  for(let i=0;i<p.count;i++)if(p.getZ(i)<=b.min.z+1e-6)points.push(new Vector2(p.getX(i),p.getY(i)));
  const ring=[];
  convexOutline(points,ring);
  const rim=new Box3();
  for(const pt of ring)rim.expandByPoint(vec().set(pt.x,pt.y,b.min.z));
  rim.max.z=b.max.z;
  const planes=[[0,0,1,rim.max.z],[0,0,-1,-rim.min.z],[1,0,0,rim.max.x],[-1,0,0,-rim.min.x],
    [0,1,0,rim.max.y],[0,-1,0,-rim.min.y]];
  let coreX=Infinity,coreY=Infinity;

  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y,n=Math.hypot(dx,dy);
    if(Math.min(Math.abs(dx),Math.abs(dy))>1e-7&&n>0){
      planes.push([dy/n,-dx/n,0,(dy*a.x-dx*a.y)/n]);
      coreX=Math.min(coreX,Math.abs(a.x),Math.abs(b.x));coreY=Math.min(coreY,Math.abs(a.y),Math.abs(b.y));
    }
  }
  const tips=[vec().set(0,0,b.min.z),vec().set(0,0,b.max.z)];
  // Samples on the real card rim supply the converse test when the card tip
  // crosses the middle of a much larger glass triangle.
  for(let i=0;i<ring.length;i+=Math.max(1,Math.floor(ring.length/12))){
    const xy=ring[i];tips.push(vec().set(xy.x,xy.y,b.min.z),vec().set(xy.x,xy.y,b.max.z));
  }
  // Retain the exact convex stock as well. A resting contact can sit on a
  // bevel, outside the inner prism used for swept impulse witnesses.
  const skinPlanes=[[0,0,1,b.max.z],[0,0,-1,-b.min.z]],center=b.getCenter(vec());
  const a=vec(),ba=vec(),ca=vec(),seen=new Set();
  const indices=shape.index, count=indices?indices.count:p.count;
  function vertex(v,i){return v.fromBufferAttribute(p,indices?indices.getX(i):i);}
  for(let i=0;i<count;i+=3){
    vertex(a,i);vertex(ba,i+1).sub(a);vertex(ca,i+2).sub(a);ba.cross(ca);
    if(ba.lengthSq()<1e-18)continue;
    ba.normalize();let d=ba.dot(a);
    if(ba.dot(center)>d){ba.negate();d=-d;}
    if(Math.abs(ba.z)>.999999)continue;
    const key=[ba.x,ba.y,ba.z,d].map(x=>Math.round(x*1e6)).join(',');
    if(!seen.has(key)){seen.add(key);skinPlanes.push([ba.x,ba.y,ba.z,d]);}
  }
  const shapeInfo={planes,tips,box:rim,skinPlanes,skinBox:b,coreX,coreY,size:b.getSize(vec()).length()*.5};
  stockCache.set(shape,shapeInfo);return shapeInfo;
}

function surface(geometry,start=0,end=geometry.index?.count??geometry.attributes.position.count,box=null){
  const full=!box&&start===0&&end===(geometry.index?.count??geometry.attributes.position.count);
  if(full&&surfaceCache.has(geometry))return surfaceCache.get(geometry);
  if(!box&&!geometry.boundingBox)geometry.computeBoundingBox();
  const bounds=box||geometry.boundingBox;
  const info={p:geometry.attributes.position,index:geometry.index,start,end,box:bounds,blocks:null,
    size:bounds.getSize(vec()).length()*.5,center:bounds.getCenter(vec())};
  if(full)surfaceCache.set(geometry,info);return info;
}

// Preserve the rendered triangles. Local blocks of adjacent indices cheaply
// discard most of a finely corrugated sheet without sampling a convex proxy.
function blocks(shape) {
  if(shape.blocks)return shape.blocks;
  const out=[],vertex=vec(),{p,index,start,end}=shape;
  for(let n=start;n<end;n+=blockSize*3){
    const stop=Math.min(end,n+blockSize*3),box=new Box3();
    for(let k=n;k<stop;k++)box.expandByPoint(vertex.fromBufferAttribute(p,index?index.getX(k):k));
    out.push({box,start:n,end:stop,center:box.getCenter(vec()),half:box.getSize(vec()).multiplyScalar(.5)});
  }
  shape.blocks=out;return out;
}

export {stock as cardPrism,surface as glassSurface,blocks as surfaceBlocks};

function pose() {return {p:vec(),q:new Quaternion(),s:vec()};}
function read(m,v){m.decompose(v.p,v.q,v.s);}
function newTrack(){
  return {before:new Matrix4(),after:new Matrix4(),guide:new Matrix4(),shown:new Matrix4(),speed:new Float64Array(16),
    a:pose(),b:pose(),ready:false,seen:false};
}

export function createPaddleContacts({works,parts,shards,onHit}) {
  const cards=works.map(w=>({track:newTrack(),work:w,shape:stock(w.mesh.userData.stockGeometry)}));
  const geometry=shards.geometry,ids=geometry.attributes.piece;
  const runs=parts.map(()=>[Infinity,-1]);
  for(let k=0;k<ids.count;k++){
    const range=runs[ids.getX(k)];range[0]=Math.min(range[0],k);range[1]=k+1;
  }
  function body(kind,target,piece,index,shape) {
    return {kind,target,piece,index,shape,track:newTrack(),latched:new Uint8Array(cards.length),cool:new Float64Array(cards.length)};
  }
  const chips=parts.map((p,i)=>body('shard',p,null,i,surface(geometry,...runs[i],p.cutBounds)));
  const sheets=[],sheetMap=new WeakMap();
  let pieceCount=0;
  let previousTime=NaN,previousScroll=NaN,time=0,dt=.016,moving=false;
  const position=vec(),scale=vec(),q=new Quaternion();
  const cur=new Matrix4(),inverse=new Matrix4(),delta=new Matrix4();
  const card0=new Matrix4(),card1=new Matrix4(),glass0=new Matrix4(),glass1=new Matrix4();
  const rel0=new Matrix4(),rel1=new Matrix4(),inv0=new Matrix4(),inv1=new Matrix4();
  const query=new Box3(),extra=new Box3(),other=vec(),range0=vec(),range1=vec();
  const local=[vec(),vec(),vec()],from=[vec(),vec(),vec()],to=[vec(),vec(),vec()];
  const cardPoint=vec(),glassPoint=vec(),normal=vec(),contact=vec(),temp=vec();
  const cardVelocity=vec(),glassVelocity=vec(),relative=vec(),ray=new Ray(),crossing=vec();
  const faceNormals=new Map();
  const probe0=[],probe1=[],probeBoxes=[],triangleBox=new Box3();
  let entry=0,face=null,sectionNumber=0,angleBound=0;
  const midInverse=new Matrix4();

  function at(track,t,m) {
    return m.compose(position.lerpVectors(track.a.p,track.b.p,t),q.slerpQuaternions(track.a.q,track.b.q,t),scale.lerpVectors(track.a.s,track.b.s,t));
  }
  function speedField(t) {
    for(let i=0;i<16;i++)t.speed[i]=(t.after.elements[i]-t.before.elements[i])/dt;
  }
  function speedAt(p,t,out) {
    const e=t.speed;
    return out.set(e[0]*p.x+e[4]*p.y+e[8]*p.z+e[12],e[1]*p.x+e[5]*p.y+e[9]*p.z+e[13],e[2]*p.x+e[6]*p.y+e[10]*p.z+e[14]);
  }
  function cardFrame(track,m) {
    track.seen=true;track.after.copy(m);
    if(track.ready){track.before.copy(track.shown);read(track.before,track.a);read(m,track.b);speedField(track);}
  }
  function glassFrame(track,m) {
    track.seen=true;
    if(track.ready){
      track.before.copy(track.shown);
      // Carry the last actually drawn offset along the glass's natural motion.
      // A card cannot strike an invisible position left on the original orbit.
      delta.copy(m).multiply(inverse.copy(track.guide).invert());
      track.after.multiplyMatrices(delta,track.shown);
      read(track.before,track.a);read(track.after,track.b);speedField(track);
    }
    track.guide.copy(m);
  }

  function segment(a,b,stock) {
    let lo=0,hi=1,first=null,nearest=-Infinity,insideFace=null;
    const planes=stock.planes;
    for(let i=0;i<planes.length;i++){
      if(i===6){
        const f=Math.max(0,lo);
        if(Math.abs(a.x+(b.x-a.x)*f)<=stock.coreX||Math.abs(a.y+(b.y-a.y)*f)<=stock.coreY)break;
      }
      const h=planes[i];
      const va=a.x*h[0]+a.y*h[1]+a.z*h[2]-h[3];
      const vb=b.x*h[0]+b.y*h[1]+b.z*h[2]-h[3];
      if(va>isNear&&vb>isNear)return false;
      if(va>nearest){nearest=va;insideFace=h;}
      if(va>vb+isNear){const x=va/(va-vb);if(x>=lo){lo=x;first=h;}}
      else if(vb>va+isNear)hi=Math.min(hi,va/(va-vb));
      if(lo>hi+isNear)return false;
    }
    entry=Math.max(0,lo);face=first||insideFace;return true;
  }
  // Six bits locate a point outside the stock’s box. A common bit at both
  // ends on all three triangle vertices excludes their entire swept prism.
  function outcode(p,box) {
    return (p.x<box.min.x?1:p.x>box.max.x?2:0) |
           (p.y<box.min.y?4:p.y>box.max.y?8:0) |
           (p.z<box.min.z?16:p.z>box.max.z?32:0);
  }
  // A sheet's local AABB may intersect a thin, tilted card's broad box even
  // when the sheet is entirely on one side of its face. Use slab supports at
  // both ends of the step before visiting the individual mesh triangles.
  function blockOutside(block,box,e0,e1) {
    const c=block.center,h=block.half;
    for(let step=0;step<3;step++){
      const i=(step+2)%3;
      const x=c.x*e0[i]+c.y*e0[i+4]+c.z*e0[i+8]+e0[i+12];
      const a=h.x*Math.abs(e0[i])+h.y*Math.abs(e0[i+4])+h.z*Math.abs(e0[i+8]);
      const min=i===0?box.min.x:i===1?box.min.y:box.min.z;
      const max=i===0?box.max.x:i===1?box.max.y:box.max.z;
      const sign=x-a>max?1:x+a<min?-1:0;
      if(!sign)continue;
      const y=c.x*e1[i]+c.y*e1[i+4]+c.z*e1[i+8]+e1[i+12];
      const b=h.x*Math.abs(e1[i])+h.y*Math.abs(e1[i+4])+h.z*Math.abs(e1[i+8]);
      if(sign>0?y-b>max:y+b<min)return true;
    }
    return false;
  }
  function sweptSphere(card,b) {
    const a=card.track,g=b.track;
    range0.copy(b.shape.center).applyMatrix4(g.before).sub(a.a.p);
    range1.copy(b.shape.center).applyMatrix4(g.after).sub(a.b.p).sub(range0);
    const t=Math.min(1,Math.max(0,-range0.dot(range1)/(range1.lengthSq()||1)));
    const rc=card.shape.size*Math.max(a.a.s.x,a.a.s.y,a.a.s.z,a.b.s.x,a.b.s.y,a.b.s.z);
    const rg=b.shape.size*Math.max(g.a.s.x,g.a.s.y,g.a.s.z,g.b.s.x,g.b.s.y,g.b.s.z);
    return range0.addScaledVector(range1,t).lengthSq()<=(rc+rg+.02)**2;
  }

  function send(card,b,j,frac,cardNormal) {
    const g=b.track,ct=card.track;
    speedAt(cardPoint,ct,cardVelocity);
    const speedSq=cardVelocity.lengthSq();if(speedSq<.012)return false;
    // Almost all rejected crossings are against the same cap. Use the
    // midpoint normal as a cheap conservative rejection before exact
    // interpolation, including a bound for the substep's angular sweep.
    if(cardNormal){
      let n=faceNormals.get(face);
      if(!n){n=vec();faceNormals.set(face,n);}
      if(n.frame!==sectionNumber){
        const v=midInverse.elements,x=face[0],y=face[1],z=face[2];
        n.set(v[0]*x+v[1]*y+v[2]*z,v[4]*x+v[5]*y+v[6]*z,v[8]*x+v[9]*y+v[10]*z).normalize();n.frame=sectionNumber;
      }
      if(cardVelocity.dot(n)+Math.sqrt(speedSq)*angleBound<.035)return false;
      speedAt(glassPoint,g,glassVelocity);relative.subVectors(cardVelocity,glassVelocity);
      if(relative.dot(n)+relative.length()*angleBound<.042)return false;
    } else {
      speedAt(glassPoint,g,glassVelocity);relative.subVectors(cardVelocity,glassVelocity);
    }
    const m=cardNormal?at(ct,frac,card1):at(g,frac,glass1);
    const e=inverse.copy(m).invert().elements,x=normal.x,y=normal.y,z=normal.z;
    normal.set(e[0]*x+e[1]*y+e[2]*z,e[4]*x+e[5]*y+e[6]*z,e[8]*x+e[9]*y+e[10]*z).normalize();
    const closing=relative.dot(normal);
    if(closing<.042||cardVelocity.dot(normal)<.035)return false;
    if(!b.latched[j]&&time>=b.cool[j]){
      b.cool[j]=time+130;
      contact.copy(glassPoint).applyMatrix4(at(g,frac,glass1));
      const centre=other.copy(b.shape.center).applyMatrix4(glass1);
      onHit({kind:b.kind,target:b.target,piece:b.piece,index:b.index,cardIndex:j,
        pose:glass1.clone(),point:contact.clone(),velocity:cardVelocity.clone(),normal:normal.clone(),closingSpeed:closing,lever:contact.clone().sub(centre)});
    }
    b.latched[j]=1;return true;
  }
  function section(card,b,j,t0,t1) {
    const s=b.shape,stock=card.shape;
    sectionNumber++;angleBound=(t1-t0)*card.track.a.q.angleTo(card.track.b.q)*.5+1e-5;
    midInverse.copy(at(card.track,(t0+t1)*.5,card0)).invert();
    at(card.track,t0,card0);at(card.track,t1,card1);at(b.track,t0,glass0);at(b.track,t1,glass1);
    rel0.copy(card0).invert().multiply(glass0);rel1.copy(card1).invert().multiply(glass1);
    inv0.copy(rel0).invert();inv1.copy(rel1).invert();
    query.copy(stock.box).applyMatrix4(inv0).union(extra.copy(stock.box).applyMatrix4(inv1));
    if(!query.intersectsBox(s.box))return false;
    for(let k=0;k<stock.tips.length;k++){
      (probe0[k]??=vec()).copy(stock.tips[k]).applyMatrix4(inv0);
      (probe1[k]??=vec()).copy(stock.tips[k]).applyMatrix4(inv1);
      (probeBoxes[k]??=new Box3()).set(probe0[k],probe0[k]).expandByPoint(probe1[k]);
    }
    for(const block of blocks(s)){
      if(!query.intersectsBox(block.box)||blockOutside(block,stock.box,rel0.elements,rel1.elements))continue;
      for(let k=block.start;k<block.end;k+=3){
        for(let v=0;v<3;v++)local[v].fromBufferAttribute(s.p,s.index?s.index.getX(k+v):k+v);
        triangleBox.set(local[0],local[0]).expandByPoint(local[1]).expandByPoint(local[2]);
        if(!query.intersectsBox(triangleBox))continue;
        let outside=63;
        for(let v=0;v<3;v++){
          from[v].copy(local[v]).applyMatrix4(rel0);to[v].copy(local[v]).applyMatrix4(rel1);
          outside &= outcode(from[v],stock.box) & outcode(to[v],stock.box);
        }
        if(outside)continue;
        for(let v=0;v<3;v++){
          if(segment(from[v],to[v],stock)){
            const f=entry;glassPoint.copy(local[v]);cardPoint.lerpVectors(from[v],to[v],f);
            normal.fromArray(face);
            if(send(card,b,j,t0+(t1-t0)*f,true))return true;
          }
        }
        // Also detect a long glass edge slicing a face with both endpoints out.
        for(let v=0;v<3;v++){
          const w=(v+1)%3;
          if(segment(to[v],to[w],stock)){
            glassPoint.lerpVectors(local[v],local[w],entry);cardPoint.lerpVectors(to[v],to[w],entry);normal.fromArray(face);
            if(send(card,b,j,t1,true))return true;
          }
        }
        // Conversely, a card corner can enter a broad triangle entirely between
        // frame endpoints. Use the genuine card rim and the actual glass skin.
        for(let u=0;u<stock.tips.length;u++){
          if(!probeBoxes[u].intersectsBox(triangleBox))continue;
          ray.origin.copy(probe0[u]);ray.direction.subVectors(probe1[u],probe0[u]);
          const len=ray.direction.length();if(len<1e-8)continue;
          ray.direction.multiplyScalar(1/len);
          if(!ray.intersectTriangle(local[0],local[1],local[2],true,crossing))continue;
          const dist=crossing.distanceTo(ray.origin);if(dist>len+1e-7)continue;
          glassPoint.copy(crossing);cardPoint.copy(stock.tips[u]);
          normal.subVectors(local[2],local[0]).cross(temp.subVectors(local[1],local[0]));
          if(send(card,b,j,t0+(t1-t0)*dist/len,false))return true;
        }
      }
    }
    return false;
  }
  function capture(b,m) {
    glassFrame(b.track,m);
    if(!moving||!b.track.ready)return;
    for(let j=0;j<cards.length;j++) {
      const c=cards[j];
      if(!c.track.seen||!c.track.ready||!sweptSphere(c,b)){b.latched[j]=0;continue;}
      if(time<b.cool[j])continue;
      if(b.latched[j]){
        // Re-arm after real spatial separation. A rippled sheet sliding along
        // the same card edge receives one strike, not a tap on every ridge.
        rel1.copy(c.track.after).invert().multiply(b.track.after);
        query.copy(b.shape.box).applyMatrix4(rel1);
        const pad=.028/Math.max(.001,Math.min(c.track.b.s.x,c.track.b.s.y,c.track.b.s.z));
        extra.copy(c.shape.skinBox).expandByScalar(pad);
        if(query.intersectsBox(extra))continue;
        b.latched[j]=0;
      }
      const rotation=c.track.a.q.angleTo(c.track.b.q)+b.track.a.q.angleTo(b.track.b.q);
      const steps=Math.max(1,Math.min(20,Math.ceil(rotation/.12)));
      let touched=false;
      for(let step=0;step<steps&&!touched;step++)touched=section(c,b,j,step/steps,(step+1)/steps);
      if(!touched)b.latched[j]=0;
    }
  }
  function sheet(piece) {
    let group=sheetMap.get(piece);
    if(group)return group;
    const index=pieceCount++;
    group=[body('pane',piece.mesh,piece,index,surface(piece.mesh.geometry))];
    for(const offcut of piece.mesh.children)if(offcut.isMesh)group.push(body('offcut',offcut,piece,index,surface(offcut.geometry)));
    sheetMap.set(piece,group);sheets.push(...group);return group;
  }
  function reset() {
    previousScroll=previousTime=NaN;moving=false;
    for(const c of cards)c.track.ready=c.track.seen=false;
    for(const b of chips.concat(sheets)){b.track.ready=b.track.seen=false;b.latched.fill(0);b.cool.fill(0);}
  }
  return {
    get moving(){return moving;},
    begin(scroll,now=performance.now()) {
      time=now;dt=Math.max(1/240,Math.min(.065,(time-previousTime)/1000))||1/60;
      moving=Number.isFinite(previousScroll)&&Math.abs(scroll-previousScroll)>.12;
      previousScroll=scroll;previousTime=time;
      for(const c of cards){
        c.track.seen=false;
        if(c.work.mesh.visible)cardFrame(c.track,c.work.mesh.matrixWorld);
      }
      for(const b of chips)b.track.seen=false;
      for(const b of sheets)b.track.seen=false;
    },
    shards(){
      if(!shards.visible)return;
      const glassness=shards.material.uniforms.uPieceGlass.value;
      for(let i=0;i<chips.length;i++)if(glassness[i]>.2)capture(chips[i],cur.multiplyMatrices(shards.matrixWorld,parts[i].matrix));
    },
    pane(piece){
      if(!piece.mesh.visible)return;
      piece.mesh.updateWorldMatrix(true,true);
      for(const b of sheet(piece))if(b.target.visible)capture(b,b.target.matrixWorld);
    },
    end(){
      for(const c of cards){const t=c.track;if(t.seen)t.shown.copy(t.after);t.ready=t.seen;}
      for(const b of chips){
        const t=b.track;
        if(t.seen)t.shown.multiplyMatrices(shards.matrixWorld,b.target.matrix);
        t.ready=t.seen;
      }
      for(const b of sheets){
        const t=b.track;
        if(t.seen){b.target.updateWorldMatrix(true,false);t.shown.copy(b.target.matrixWorld);}
        t.ready=t.seen;
      }
    },
    reset
  };
}
