import { Box3, Matrix4, Quaternion, Vector3 } from './vendor/three.module.min.js';
import { cardPrism, glassSurface, surfaceBlocks } from './paddle-contacts.js?v=free-glass';

const vec=()=>new Vector3();
const workToGlass=new Matrix4(), glassToWork=new Matrix4();
const region=new Box3(),triBox=new Box3(), tri=[vec(),vec(),vec()];
const edgesA=[],edgesB=[];

function put(points,i,source){
  if(!points[i])points[i]=vec();
  return points[i].copy(source);
}

// Intersect a rendered glass triangle with the actual front, rear, rounded
// corners and bevel faces of the stock. A screen overlap or overlapping
// enclosing boxes merely gets the pair to this test.
function cutsStock(stock) {
  if(!triBox.setFromPoints(tri).intersectsBox(stock.skinBox))return false;
  let a=edgesA,b=edgesB,count=3;
  for(let i=0;i<3;i++)put(a,i,tri[i]);
  for(const [x,y,z,d] of stock.skinPlanes){
    let next=0,prev=a[count-1],pDist=x*prev.x+y*prev.y+z*prev.z-d;
    for(let i=0;i<count;i++){
      const p=a[i],dist=x*p.x+y*p.y+z*p.z-d;
      if((dist<0)!==(pDist<0))put(b,next++,prev).lerp(p,pDist/(pDist-dist));
      if(dist<=0)put(b,next++,p);
      prev=p;pDist=dist;
    }
    if(!next)return false;
    [a,b]=[b,a];count=next;
  }
  return true;
}

function touches(shell,card,stock){
  const {shape,part}=shell;
  glassToWork.copy(card.matrixWorld).invert().multiply(part.matrixWorld);
  workToGlass.copy(glassToWork).invert();
  region.copy(stock.skinBox).applyMatrix4(workToGlass);
  if(!region.intersectsBox(shape.box))return false;
  const blocks=surfaceBlocks(shape), {index,p}=shape;
  for(let n=0;n<blocks.length;n++){
    const i=(shell.lastBlock+n)%blocks.length,block=blocks[i];
    if(!region.intersectsBox(block.box))continue;
    for(let j=block.start;j<block.end;j+=3){
      for(let k=0;k<3;k++)tri[k].fromBufferAttribute(p,index?index.getX(j+k):j+k).applyMatrix4(glassToWork);
      if(cutsStock(stock)){shell.lastBlock=i;return true;}
    }
  }
  return false;
}

function support(pos,matrix,axis,sign){
  const a=pos.array,e=matrix.elements;
  const x=sign*(axis.x*e[0]+axis.y*e[1]+axis.z*e[2]);
  const y=sign*(axis.x*e[4]+axis.y*e[5]+axis.z*e[6]);
  const z=sign*(axis.x*e[8]+axis.y*e[9]+axis.z*e[10]);
  let extent=-Infinity;
  for(let i=0;i<a.length;i+=3)extent=Math.max(extent,x*a[i]+y*a[i+1]+z*a[i+2]);
  return extent*sign+e[12]*axis.x+e[13]*axis.y+e[14]*axis.z;
}

// A distant tip of a notched or wavy sheet may project beyond the corner
// that is actually touching. Refine the support bound against the triangles
// so the first touch of a bevel cannot jump the entire bounding hull.
function clearTravel(shell,card,stock,axis,upper){
  const e=shell.part.matrixWorld.elements,px=e[12],py=e[13],pz=e[14];
  let lo=0,hi=upper;
  for(let i=0;i<8 && hi-lo>.0025;i++){
    const t=(lo+hi)*.5;
    e[12]=px+t*axis.x;e[13]=py+t*axis.y;e[14]=pz+t*axis.z;
    if(touches(shell,card,stock))lo=t;
    else hi=t;
  }
  e[12]=px;e[13]=py;e[14]=pz;
  return hi;
}

export function createPaneGuard(mesh){
  const shells=[mesh,...mesh.children].map(part=>({part,shape:glassSurface(part.geometry),lastBlock:0}));
  const normals=Array.from({length:15},vec), a=normals.slice(0,3),b=normals.slice(3,6);
  const centre=vec(), direction=vec(), push=vec(), normalLocal=vec(), q=new Quaternion();
  const contacts=new WeakMap(), bounds=new Box3(),workBounds=new Box3();
  let time=0,rawLast=NaN;
  function gap(shell,card,axis){
    return support(shell.shape.p,shell.part.matrixWorld,axis,-1)
      -support(card.userData.stockGeometry.attributes.position,card.matrixWorld,axis,1);
  }
  function firstNormal(shell,card) {
    card.matrixWorld.extractBasis(...a);shell.part.matrixWorld.extractBasis(...b);
    for(let i=0;i<6;i++)normals[i].normalize();
    let n=6;
    for(const x of a)for(const y of b)normals[n++].crossVectors(x,y).normalize();
    centre.copy(shell.shape.center).applyMatrix4(shell.part.matrixWorld).sub(card.position);
    let best=-Infinity;
    for(const axis of normals){
      if(axis.lengthSq()<.5)continue;
      if(axis.dot(centre)<0)axis.negate();
      const g=gap(shell,card,axis);
      if(g>best){best=g;direction.copy(axis);}
    }
    return best;
  }
  return (works,dt,clock)=>{
    if(!works)return;
    // A jump to another station starts directly on its orbit. During normal
    // motion, pressure from a real contact relaxes continuously after release.
    const seek=Math.abs(clock-rawLast)>.46;
    const elapsed=Math.min(.08,Math.max(0,dt));
    rawLast=clock;time+=elapsed;
    if(seek)push.set(0,0,0);
    else push.multiplyScalar(Math.exp(-elapsed/.105));
    if(push.lengthSq()<1e-10)push.set(0,0,0);
    mesh.position.add(push);
    mesh.updateMatrixWorld();
    for(const {mesh:card} of works){
      if(!card.visible)continue;
      const stock=cardPrism(card.userData.stockGeometry);
      workBounds.copy(stock.skinBox).applyMatrix4(card.matrixWorld);
      for(const shell of shells){
        bounds.copy(shell.shape.box).applyMatrix4(shell.part.matrixWorld);
        if(!bounds.intersectsBox(workBounds)||!touches(shell,card,stock))continue;
        let lock=contacts.get(card),g;
        // Stick with the first separating side while the card leans on this
        // pane. The contact normal follows the card as its edge turns.
        if(!seek && lock && time-lock.last<.23){
          direction.copy(lock.local).applyQuaternion(card.quaternion);
          g=gap(shell,card,direction);
        }else{
          g=firstNormal(shell,card);
          normalLocal.copy(direction).applyQuaternion(q.copy(card.quaternion).invert());
          if(!lock){lock={local:vec(),last:time};contacts.set(card,lock);}
          lock.local.copy(normalLocal);
        }
        lock.last=time;
        const move=clearTravel(shell,card,stock,direction,Math.max(0,-g))+.0015*mesh.scale.x;
        push.addScaledVector(direction,move);
        mesh.position.addScaledVector(direction,move);
        mesh.updateMatrixWorld();
      }
    }
  };
}
