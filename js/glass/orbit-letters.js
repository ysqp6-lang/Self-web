import * as THREE from './vendor/three.module.min.js';
import { ArtGlass } from './glass.js';
import { glyphCuts, glyphOutlines } from './glyph-cuts.js';
import { makeInkMaterial, inkCoords } from './ink-glaze.js';

function shape(loops) {
  function ring(points, path) {
    path.moveTo(...points[0]);
    for (const xy of points.slice(1)) path.lineTo(...xy);
    path.closePath();
    return path;
  }
  const outer=ring(loops[0],new THREE.Shape());
  outer.holes=loops.slice(1).map(points=>ring(points,new THREE.Path()));
  return outer;
}

function bounds(points) {
  return new THREE.Box2().setFromPoints(points.map(([x,y])=>new THREE.Vector2(x,y)));
}

function isCut(x,y,original) {
  // Outside contours and counters keep their polish. Only newly exposed interior
  // walls have rough chipped facets; both halves share the same jagged seam.
  for (const ring of original) {
    for (let i=0;i<ring.length;i++) {
      const [ax,ay]=ring[i], [bx,by]=ring[(i+1)%ring.length];
      const dx=bx-ax,dy=by-ay;
      const t=THREE.MathUtils.clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy || 1),0,1);
      if (Math.hypot(x-ax-t*dx,y-ay-t*dy)<.019) return false;
    }
  }
  return true;
}

// ExtrudeGeometry duplicates vertices per triangle. Share curved shoulder normals
// while keeping the cut ends and the flat cap distinct.
function smoothGlazeEdges(geometry) {
  const {position,normal}=geometry.attributes;
  const adjacent=new Map();
  for(let i=geometry.groups[0].count;i<position.count;i++){
    const key=[position.getX(i),position.getY(i),position.getZ(i)]
      .map(v=>Math.round(v*1e5)).join('/');
    if(!adjacent.has(key)) adjacent.set(key,[]);
    adjacent.get(key).push(i);
  }
  for(const indices of adjacent.values()){
    const originals=indices.map(i=>new THREE.Vector3().fromBufferAttribute(normal,i));
    indices.forEach((index,i)=>{
      const sum=new THREE.Vector3();
      for(const direction of originals) if(direction.dot(originals[i])>.84) sum.add(direction);
      sum.normalize();
      normal.setXYZ(index,sum.x,sum.y,sum.z);
    });
  }
}

export function glazedGeometry(loops) {
  const box=bounds(loops[0]), center=box.getCenter(new THREE.Vector2());
  const geometry=new THREE.ExtrudeGeometry(shape(loops),{depth:.14,bevelThickness:.019,bevelSize:.012,bevelSegments:4});
  smoothGlazeEdges(geometry);
  const pos=geometry.attributes.position, uv=[];
  for(let i=0;i<pos.count;i++) uv.push(...inkCoords(pos.getX(i),pos.getY(i)));
  geometry.setAttribute('inkUV',new THREE.Float32BufferAttribute(uv,2));
  geometry.translate(-center.x,-center.y,-.07);
  return {geometry,center,height:box.max.y-box.min.y};
}

export function makeLetters(scene, quality, relief) {
  const glaze = makeInkMaterial(relief);
  const letters=glyphOutlines.map(({glyph,loops})=>{
    const {geometry,center,height}=glazedGeometry(loops);
    const mesh=new THREE.Mesh(geometry,glaze);scene.add(mesh);
    return {glyph,mesh,center,height};
  });
  const data={position:[],normal:[],inkUV:[],piece:[],chip:[]}, parts=[];
  for (const {glyph,loops} of glyphCuts.filter(p=>p.glyph!=='K')) {
    const li=letters.findIndex(l=>l.glyph===glyph), letter=letters[li];
    const center=bounds(loops[0]).getCenter(new THREE.Vector2());
    const id=parts.length;
    const geo=new THREE.ExtrudeGeometry(shape(loops),{depth:.14,bevelSize:.004,bevelThickness:.008,bevelSegments:1});
    const pos=geo.attributes.position, normal=geo.attributes.normal;
    const span=bounds(loops[0]).getSize(new THREE.Vector2());
    const slopeX=.042*Math.cos(id*2.1)/span.x, slopeY=.039*Math.sin(id*1.2)/span.y;
    for(let i=0;i<pos.count;i+=3) {
      const x=(pos.getX(i)+pos.getX(i+1)+pos.getX(i+2))/3, y=(pos.getY(i)+pos.getY(i+1)+pos.getY(i+2))/3;
      const chip=Math.abs(normal.getZ(i))<.85 && isCut(x,y,glyphOutlines[li].loops);
      for(let j=i;j<i+3;j++) {
        const dx=pos.getX(j)-center.x,dy=pos.getY(j)-center.y,z=pos.getZ(j);
        const front=(z+.008)/.156,delta=dx*slopeX+dy*slopeY;
        const nz=normal.getZ(j)/(1+delta/.156);
        const n=new THREE.Vector3(normal.getX(j)-nz*front*slopeX,normal.getY(j)-nz*front*slopeY,nz);
        if(chip) n.z+=.17*Math.sin(i*.57+id);
        n.normalize();
        data.position.push(dx,dy,z-.07+delta*front); data.normal.push(n.x,n.y,n.z);
        data.inkUV.push(...inkCoords(pos.getX(j),pos.getY(j)));
        data.piece.push(id); data.chip.push(chip ? 1 : 0);
      }
    }
    parts.push({letter:li, local:new THREE.Vector3(center.x-letter.center.x,center.y-letter.center.y,0),
      matrix:new THREE.Matrix4(),radius:Math.hypot(span.x/2+.01,span.y/2+.01,.12), radial:id*2.39996+.21, id});
    geo.dispose();
  }
  const geometry=new THREE.BufferGeometry();
  for(const [key,arr] of Object.entries(data)) geometry.setAttribute(key,new THREE.Float32BufferAttribute(arr,key==='inkUV'?2:key==='chip'||key==='piece'?1:3));
  geometry.setAttribute('shapePosition',geometry.attributes.position);
  const shards=new ArtGlass({type:'fracture',geometry,quality,thickness:.14,edgeColor:'#b1aabb',roughness:.055});
  shards.material.defines={ORBIT_PIECES:1,PIECE_COUNT:parts.length};
  Object.assign(shards.material.uniforms,{uPiecePose:{value:parts.map(p=>p.matrix)},uPieceGlass:{value:new Float32Array(parts.length).fill(-1)},...glaze.uniforms});
  shards.frustumCulled=false;
  return {letters,parts,shards,glaze};
}
