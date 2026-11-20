import { Box3, Matrix4, Vector3 } from './vendor/three.module.min.js';
import { cardPrism } from './paddle-contacts.js?v=free-glass';

const vec=()=>new Vector3();
const signed=(h,v)=>h[0]*v.x+h[1]*v.y+h[2]*v.z-h[3];
const identity=new Matrix4();

// Index the vertices of each real cut once. The rendered mesh has repeated
// positions along its hard edges; a shared vertex still belongs to each face.
function cuts(parts,geometry,cardCount) {
  const chips=parts.map(()=>({vertices:[],indices:[],lookup:new Map(),
    offset:vec(),faces:new Int16Array(cardCount).fill(-1),last:new Float64Array(cardCount).fill(-1)}));
  const pos=geometry.attributes.position,ids=geometry.attributes.piece;
  for(let i=0;i<pos.count;i++){
    const chip=chips[ids.getX(i)],x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const key=x+','+y+','+z;let id=chip.lookup.get(key);
    if(id===undefined){id=chip.vertices.length;chip.lookup.set(key,id);chip.vertices.push(vec().set(x,y,z));}
    chip.indices.push(id);
  }
  for(const chip of chips)delete chip.lookup;
  return chips;
}

// Clip only when broad-phase boxes actually meet. This also covers a long
// triangle crossing a bevel with all three vertices outside the card.
function intersects(indices,points,planes,clip) {
  for(let k=0;k<indices.length;k+=3){
    let a=clip[0],b=clip[1],count=3;
    for(let i=0;i<3;i++)a[i].copy(points[indices[k+i]]);
    for(const h of planes){
      if(!count)break;
      let n=0,p=a[count-1],dp=signed(h,p);
      for(let i=0;i<count;i++){
        const q=a[i],dq=signed(h,q);
        if((dp<0)!==(dq<0)) (b[n++]??=vec()).lerpVectors(p,q,dp/(dp-dq));
        if(dq<=0)(b[n++]??=vec()).copy(q);
        p=q;dp=dq;
      }
      const swap=a;a=b;b=swap;count=n;
    }
    if(count)return true;
  }
  return false;
}

export function createCardShardContact(parts,works,shards) {
  const chips=cuts(parts,shards.geometry,works.length);
  const cards=works.map(({mesh})=>({mesh,stock:cardPrism(mesh.userData.stockGeometry),inverse:new Matrix4()}));
  const world=new Matrix4(),local=new Matrix4(), inverseParent=new Matrix4();
  const bbox=new Box3(),points=[],clip=[[vec(),vec(),vec()],[vec(),vec(),vec()]];
  const push=vec(),normal=vec(),step=vec(),origin=vec();
  let elapsed=0;

  function separate(chip,card,j) {
    const planes=card.stock.skinPlanes;
    let nearest=Infinity,nearestFace=-1,oldDepth=Infinity;
    const old=elapsed-chip.last[j]<.18?chip.faces[j]:-1;
    // A displacement that puts the entire cut beyond a supporting face is
    // sufficient. Measure world depths so card aspect and bevels are respected.
    const e=card.inverse.elements;
    for(let i=0;i<planes.length;i++){
      const h=planes[i];let min=Infinity;
      for(let v=0;v<chip.vertices.length;v++)min=Math.min(min,signed(h,points[v]));
      if(min>.0000001)return false;
      const x=e[0]*h[0]+e[1]*h[1]+e[2]*h[2];
      const y=e[4]*h[0]+e[5]*h[1]+e[6]*h[2];
      const z=e[8]*h[0]+e[9]*h[1]+e[10]*h[2];
      const depth=-min/Math.hypot(x,y,z);
      if(i===old)oldDepth=depth;
      if(depth<nearest){nearest=depth;nearestFace=i;}
    }
    if(nearestFace<0||!intersects(chip.indices,points,planes,clip))return false;
    if(old>=0&&old!==nearestFace){
      const a=planes[old],b=planes[nearestFace];
      if(oldDepth<nearest+.022 || a[0]*b[0]+a[1]*b[1]+a[2]*b[2]<-.84){
        nearestFace=old;nearest=oldDepth;
      }
    }
    const h=planes[nearestFace];
    normal.set(e[0]*h[0]+e[1]*h[1]+e[2]*h[2],e[4]*h[0]+e[5]*h[1]+e[6]*h[2],
      e[8]*h[0]+e[9]*h[1]+e[10]*h[2]).normalize();
    push.copy(normal).multiplyScalar(nearest+.0015);
    chip.faces[j]=nearestFace;chip.last[j]=elapsed;
    return true;
  }

  function clear(glassness,seconds=1/60) {
    const dt=Math.max(0,Math.min(.15,seconds));elapsed+=dt;
    const decay=Math.exp(-dt*8);
    const parent=shards.matrixWorld??identity;inverseParent.copy(parent).invert();
    for(const card of cards)if(card.mesh.visible)card.inverse.copy(card.mesh.matrixWorld).invert();
    for(let i=0;i<chips.length;i++){
      const chip=chips[i],part=parts[i],m=part.matrix;
      if(glassness[i]<=.05){chip.offset.setScalar(0);chip.faces.fill(-1);continue;}
      chip.offset.multiplyScalar(decay);
      if(chip.offset.lengthSq()<1e-9)chip.offset.setScalar(0);
      world.multiplyMatrices(parent,m);
      origin.setFromMatrixPosition(world).add(chip.offset);world.setPosition(origin);
      // Resolve a second simultaneous contact only if the first moved the cut.
      for(let pass=0;pass<2;pass++){
        let moved=false;
        for(let j=0;j<cards.length;j++){
          const card=cards[j];if(!card.mesh.visible)continue;
          local.multiplyMatrices(card.inverse,world);
          bbox.copy(part.cutBounds).applyMatrix4(local);
          if(!bbox.intersectsBox(card.stock.skinBox))continue;
          for(let v=0;v<chip.vertices.length;v++)(points[v]??=vec()).copy(chip.vertices[v]).applyMatrix4(local);
          if(!separate(chip,card,j))continue;
          chip.offset.add(push);origin.add(push);world.setPosition(origin);moved=true;
        }
        if(!moved||cards.length===1)break;
      }
      if(chip.offset.lengthSq()){
        step.copy(origin).applyMatrix4(inverseParent);m.setPosition(step);
      }
    }
  }
  clear.reset=()=>{
    elapsed=0;
    for(const chip of chips){chip.offset.setScalar(0);chip.faces.fill(-1);chip.last.fill(-1);}
  };
  return clear;
}
