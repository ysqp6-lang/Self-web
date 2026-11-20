import { Matrix4, Object3D, Vector3 } from './vendor/three.module.min.js';

const vec=()=>new Vector3();
const margin=.026, apron=.56;
function smooth(x){x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);}

function cardFrame(work) {
  const stock=work.mesh.userData.stockGeometry;
  if(!stock.boundingBox)stock.computeBoundingBox();
  return {mesh:work.mesh,size:stock.boundingBox.getSize(vec()).multiplyScalar(.5),center:vec(),active:false,
    x:vec(),y:vec(),z:vec(),extent:vec(),reachZ:0};
}
function updateCard(f,m) {
  f.center.setFromMatrixPosition(m);
  f.x.setFromMatrixColumn(m,0);f.y.setFromMatrixColumn(m,1);f.z.setFromMatrixColumn(m,2);
  const sx=f.x.length(),sy=f.y.length(),sz=f.z.length();
  f.extent.set(f.size.x*sx,f.size.y*sy,f.size.z*sz);
  f.x.multiplyScalar(1/sx);f.y.multiplyScalar(1/sy);f.z.multiplyScalar(1/sz);
  f.reachZ=Math.abs(f.x.z)*f.extent.x+Math.abs(f.y.z)*f.extent.y+Math.abs(f.z.z)*f.extent.z;
}
function extentOn(axis,a,b,c){return Math.abs(axis.dot(a))+Math.abs(axis.dot(b))+Math.abs(axis.dot(c));}

// Separating axis perpendicular to a card edge and to the yield ray. Travel on
// that ray preserves these distances, including at the moment of a full flip.
function transverse(u,v,du,dv,hu,hv) {
  const n=Math.hypot(du,dv);
  return n<1e-5?-Infinity:(Math.abs(u*dv-v*du)-hu*Math.abs(dv)-hv*Math.abs(du))/n;
}
function exitDistance(pos,half,dir,backup) {
  const rate=Math.abs(dir);
  if(rate<=.26) return backup;
  const exact=Math.max(0,(half-Math.sign(dir)*pos)/rate);
  return backup+(exact-backup)*smooth((rate-.26)/.38);
}

export function createCardShardContact(parts,works,camera,{sampleCards,sampleShards}) {
  const cards=works.map(cardFrame), poses=works.map(()=>new Object3D());
  const guides=parts.map(()=>new Matrix4()), released=new Float32Array(parts.length);
  const chips=parts.map(p=>({local:p.cutBounds.getCenter(vec()),r:p.cutBounds.getSize(vec()).multiplyScalar(.5),
    slipX:.057*Math.cos(p.radial),slipY:.046*Math.sin(p.radial),
    ranges:cards.map(()=>new Map())}));
  const center=vec(),a=vec(),b=vec(),c=vec(),rel=vec(),pos=vec(),half=vec(),dir=vec(),ray=vec();
  const gap={side:0,volume:0,fore:0,back:0}, live=cards.map(()=>({lo:0,hi:0}));
  const forecast=works.map(cardFrame), snapshotMatrix=new Matrix4(), samples=new Map();
  const guideBase=cards.length*17;
  let start=0,step=1,lastTick=0,width=1,height=1;

  function basis(chip,m) {
    center.copy(chip.local).applyMatrix4(m);
    a.setFromMatrixColumn(m,0).multiplyScalar(chip.r.x);
    b.setFromMatrixColumn(m,1).multiplyScalar(chip.r.y);
    c.setFromMatrixColumn(m,2).multiplyScalar(chip.r.z);
    const eye=camera.position,depth=eye.z-center.z;
    ray.set((eye.x-center.x)/depth+chip.slipX,(eye.y-center.y)/depth+chip.slipY,1);
  }
  function measure(card) {
    rel.subVectors(center,card.center);
    pos.set(rel.dot(card.x),rel.dot(card.y),rel.dot(card.z));

    half.set(card.extent.x+extentOn(card.x,a,b,c)+margin,
      card.extent.y+extentOn(card.y,a,b,c)+margin,card.extent.z+extentOn(card.z,a,b,c)+margin);
    const rz=card.reachZ+Math.abs(a.z)+Math.abs(b.z)+Math.abs(c.z)+margin;
    gap.slab=Math.max(Math.abs(pos.x)-half.x,Math.abs(pos.y)-half.y,Math.abs(pos.z)-half.z,Math.abs(rel.z)-rz);
    gap.zFore=rz-rel.z;gap.zBack=rz+rel.z;
    dir.set(ray.dot(card.x),ray.dot(card.y),ray.dot(card.z));
    gap.side=Math.max(transverse(pos.x,pos.y,dir.x,dir.y,half.x,half.y),
      transverse(pos.y,pos.z,dir.y,dir.z,half.y,half.z),transverse(pos.z,pos.x,dir.z,dir.x,half.z,half.x));
    gap.volume=Math.max(gap.slab,gap.side);
    const fore=Math.max(0,gap.zFore),back=Math.max(0,gap.zBack);
    gap.fore=Math.min(fore,exitDistance(pos.x,half.x,dir.x,fore),exitDistance(pos.y,half.y,dir.y,fore),exitDistance(pos.z,half.z,dir.z,fore));
    gap.back=Math.min(back,exitDistance(pos.x,half.x,-dir.x,back),exitDistance(pos.y,half.y,-dir.y,back),exitDistance(pos.z,half.z,-dir.z,back));
  }
  function rayInterval(card,pair) {
    measure(card);
    let lo=-gap.zBack,hi=gap.zFore;
    for(let axis=0;axis<3;axis++) {
      const u=pos.getComponent(axis),r=half.getComponent(axis),n=dir.getComponent(axis);
      if(Math.abs(n)<1e-8){if(Math.abs(u)>r){lo=Infinity;break;}}
      else {
        const t1=(-r-u)/n,t2=(r-u)/n;
        lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));
      }
    }
    pair.lo=lo;pair.hi=hi;
  }
  // Cache guides on a fixed scroll lattice. A seek only inspects the projected
  // encounter enclosing that card and chip; distant cards are never simulated.
  function sampleAt(tick) {
    let packed=samples.get(tick);
    if(packed)return packed;
    const scroll=start+tick*step;
    sampleCards(scroll,poses);sampleShards(scroll,guides,released);
    packed=new Float32Array(guideBase+chips.length*17);
    for(let j=0;j<cards.length;j++)if(poses[j].visible){
      packed[j*17]=1;poses[j].matrix.toArray(packed,j*17+1);
    }
    for(let i=0;i<chips.length;i++)if(released[i]>.014){
      const index=guideBase+i*17;packed[index]=1;guides[i].toArray(packed,index+1);
    }
    samples.set(tick,packed);return packed;
  }
  function inspect(tick,i,j) {
    if(tick<0 || tick>lastTick)return false;
    const packed=sampleAt(tick),index=guideBase+i*17;
    if(!packed[j*17]||!packed[index])return false;
    const card=forecast[j];
    updateCard(card,snapshotMatrix.fromArray(packed,j*17+1));
    basis(chips[i],snapshotMatrix.fromArray(packed,index+1));
    measure(card);
    return gap.side<1.02;
  }
  // A complete footprint pass chooses one side, by its maximum excursion.
  // A distant depth layer never touching the card keeps its original position.
  function route(tick,i,j) {
    const routes=chips[i].ranges[j];
    if(!inspect(tick,i,j)){routes.set(tick,0);return 0;}
    let lo=tick,hi=tick;
    while(inspect(lo-1,i,j))lo--;
    while(inspect(hi+1,i,j))hi++;
    let touch=false,fore=0,back=0;
    for(let t=lo;t<=hi;t++) {
      inspect(t,i,j);
      // Allow for the maximum pointer tilt and one interval of guide motion.
      if(gap.volume<.31)touch=true;
      const weight=(1-smooth(gap.side/apron))*ray.length();
      fore=Math.max(fore,gap.fore*weight);back=Math.max(back,gap.back*weight);
    }
    const side=touch ? (fore<=back?1:-1) : 0;
    for(let t=lo;t<=hi;t++)routes.set(t,side);
    return side;
  }

  const lens=new Matrix4(), projected=Array.from({length:8},()=>vec()),slope=new Float64Array(8);
  const near=vec(),far=vec();
  const edgeCache=new WeakMap();
  function edges(guard) {
    const pts=guard.hull,len=pts.length;
    let state=edgeCache.get(guard.card);
    if(!state||state.lines.length<len*3){state={lines:new Float64Array(Math.max(160,len*3))};edgeCache.set(guard.card,state);}
    for(let k=0;k<len;k++){
      const p=pts[k],q=pts[(k+1)%len],dx=q.x-p.x,dy=q.y-p.y,inv=1/Math.max(.00001,Math.hypot(dx,dy));
      const n=k*3,nx=dy*inv,ny=-dx*inv;
      state.lines[n]=nx;state.lines[n+1]=ny;state.lines[n+2]=nx*p.x+ny*p.y;
    }
  }
  function projectChip(chip,m) {
    const p=chip.local,r=chip.r,depth=camera.position.z-far.copy(p).applyMatrix4(m).z;
    let z=-Infinity;
    for(let k=0;k<8;k++){
      const v=projected[k];
      v.set(p.x+(k&1?r.x:-r.x),p.y+(k&2?r.y:-r.y),p.z+(k&4?r.z:-r.z)).applyMatrix4(m);
      z=Math.max(z,v.z);slope[k]=depth/(camera.position.z-v.z);
      v.applyMatrix4(lens);v.x=(1+v.x)*width*.5;v.y=(1-v.y)*height*.5;
    }
    return z;
  }
  // A chip has one continuous outward passage past the incoming strand, even
  // when two card backs share the same screen area. Along that passage their
  // forbidden intervals form a union, so clearing one rim cannot re-enter another.
  function clearPrints(guards,chip,m) {
    const z=projectChip(chip,m),pad=width<700?5:8;
    const centre=near.copy(far).project(camera),py=(1-centre.y)*height*.5;
    // The incoming strand occupies the upper right. The glide fans out along
    // its inner edge with a distinct slope for each cut.
    const vx=-1,vy=.38+chip.slipY*6+.38*Math.tanh((py-height*.48)/(height*.24));
    const len=Math.hypot(vx,vy),ux=vx/len,uy=vy/len,tx=-uy,ty=ux;
    let move=0;
    for(const g of guards){
      if(z<g.farZ-1.35)continue;
      let minT=Infinity,maxT=-Infinity,maxD=-Infinity;
      for(const p of g.hull){
        const t=p.x*tx+p.y*ty;minT=Math.min(minT,t);maxT=Math.max(maxT,t);
        maxD=Math.max(maxD,p.x*ux+p.y*uy);
      }
      let bodyT0=Infinity,bodyT1=-Infinity,backup=0;
      for(let k=0;k<8;k++){
        const p=projected[k],t=p.x*tx+p.y*ty;
        bodyT0=Math.min(bodyT0,t);bodyT1=Math.max(bodyT1,t);
        backup=Math.max(backup,(maxD+pad-p.x*ux-p.y*uy)/slope[k]);
      }
      if(backup<=0)continue;
      const gap=Math.max(bodyT0-maxT,minT-bodyT1);
      const halo=Math.max(36,Math.min(width,height)*.135);
      if(gap>=halo+pad)continue;
      let need=backup;
      const lines=edgeCache.get(g.card).lines;
      for(let k=0;k<g.hull.length;k++){
        const n=k*3,nx=lines[n],ny=lines[n+1],edge=lines[n+2],dot=nx*ux+ny*uy;
        let off=-Infinity;
        for(let v=0;v<8;v++){
          const p=projected[v],d=p.x*nx+p.y*ny-edge;
          off=Math.max(off,(pad-d)/slope[v]);
        }
        if(dot>.22)need=Math.min(need,backup+(Math.max(0,off/dot)-backup)*smooth((dot-.22)/.43));
      }
      const depth=smooth((z-g.farZ+1.35)/1.28);
      const w=depth*g.weight*(1-smooth((gap-pad)/halo));
      move=Math.max(move,need*w);
    }
    if(move<.001)return false;
    near.copy(far).project(camera);near.x+=ux*move*2/width;near.y-=uy*move*2/height;
    near.unproject(camera).sub(far);const e=m.elements;e[12]+=near.x;e[13]+=near.y;e[14]+=near.z;
    return true;
  }

  function clearCardShards(glassness,scroll,backGuards) {
    const phase=Math.max(0,Math.min(lastTick,(scroll-start)/step)),tick=Math.floor(phase);
    const next=Math.min(lastTick,tick+1),mix=smooth(phase-tick);
    if(backGuards?.length) {
      lens.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      for(const guard of backGuards)edges(guard);
    }
    for(const card of cards) {card.active=card.mesh.visible;if(card.active)updateCard(card,card.mesh.matrixWorld);}
    for(let i=0;i<parts.length;i++) {
      if(glassness[i]<0) continue;
      const chip=chips[i],m=parts[i].matrix,e=m.elements;
      basis(chip,m);
      let move=0;
      for(let j=0;j<cards.length;j++) {
        const card=cards[j];if(!card.active)continue;
        measure(card);
        const baseWeight=1-smooth(gap.side/apron);
        if(baseWeight<=0)continue;
        const cache=chip.ranges[j];
        let before=cache.get(tick),after=cache.get(next);
        if(before===undefined || after===undefined) {
          before=before??route(tick,i,j);after=after??cache.get(next)??route(next,i,j);
          basis(chip,m);measure(card);
        }
        const nearest=(gap.fore<gap.back?gap.fore:-gap.back)*(1-smooth(gap.volume/.22));
        const from=before>0?gap.fore:before<0?-gap.back:nearest;
        const to=after>0?gap.fore:after<0?-gap.back:nearest;
        const want=(from+(to-from)*mix)*baseWeight;
        if(Math.abs(want)>Math.abs(move))move=want;
      }
      // Check the actual ray interval against every live tilted card. This
      // includes a neighbour that may enter while the first card is yielding.
      if(!move)continue;
      for(let j=0;j<cards.length;j++) {
        const card=cards[j];if(!card.active)continue;
        rayInterval(card,live[j]);
      }
      for(let pass=0;pass<cards.length;pass++){
        const prior=move;
        for(let j=0;j<cards.length;j++) {
          const h=live[j];
          if(cards[j].active&&move>h.lo+1e-7&&move<h.hi-1e-7)move=move>0?h.hi:h.lo;
        }
        if(prior===move)break;
      }
      e[12]+=ray.x*move;e[13]+=ray.y*move;e[14]+=move;
    }
    if(!backGuards?.length)return;
    for(let i=0;i<parts.length;i++){
      if(glassness[i]<0)continue;
      const m=parts[i].matrix,chip=chips[i];
      if(!clearPrints(backGuards,chip,m))continue;
      // Deflecting one chip round the rear print can bring it up to a second
      // card. Recheck its actual volume. Retreat along the exact viewing ray
      // then preserves the projected clearance, even on the tall portrait card.
      basis(chip,m);
      ray.set((camera.position.x-center.x)/(camera.position.z-center.z),
        (camera.position.y-center.y)/(camera.position.z-center.z),1);
      let behind=0;
      for(let pass=0;pass<cards.length;pass++){
        const prior=behind;
        for(let j=0;j<cards.length;j++)if(cards[j].active){
          const h=live[j];rayInterval(cards[j],h);
          if(behind>h.lo+.000001&&behind<h.hi-.000001)behind=h.lo;
        }
        if(behind===prior)break;
      }
      if(behind){const e=m.elements;e[12]+=ray.x*behind;e[13]+=ray.y*behind;e[14]+=behind;}
    }
  }
  clearCardShards.reset=timeline=>{
    start=timeline.start;width=timeline.viewportWidth;height=timeline.viewportHeight;step=height/30;
    lastTick=Math.ceil((timeline.end-start)/step);
    samples.clear();
    for(const chip of chips)for(const ranges of chip.ranges)ranges.clear();
  };
  return clearCardShards;
}
