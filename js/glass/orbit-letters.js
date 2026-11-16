import * as THREE from './vendor/three.module.min.js';
import { ArtGlass } from './glass.js';
import { glyphCuts, glyphOutlines } from './glyph-cuts.js';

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

export function makeLetters(scene, quality) {
  const face = new THREE.MeshStandardMaterial({color:0x302d33,roughness:.57,metalness:.13});
  const edge = new THREE.MeshStandardMaterial({color:0x514957,roughness:.29,metalness:.45});
  const letters=glyphOutlines.map(({glyph,loops})=>{
    const box=bounds(loops[0]), center=box.getCenter(new THREE.Vector2());
    const geometry=new THREE.ExtrudeGeometry(shape(loops),{depth:.14,bevelThickness:.018,bevelSize:.009,bevelSegments:2});
    geometry.translate(-center.x,-center.y,-.07);
    const mesh=new THREE.Mesh(geometry,[face,edge]);scene.add(mesh);
    return {glyph, mesh, center, height:box.max.y-box.min.y};
  });
  const data={position:[],normal:[],piece:[],chip:[]}, parts=[];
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
        data.piece.push(id); data.chip.push(chip ? 1 : 0);
      }
    }
    parts.push({letter:li, local:new THREE.Vector3(center.x-letter.center.x,center.y-letter.center.y,0),
      matrix:new THREE.Matrix4(),radius:Math.hypot(span.x/2+.01,span.y/2+.01,.12), radial:id*2.39996+.21, id});
    geo.dispose();
  }
  const geometry=new THREE.BufferGeometry();
  for(const [key,arr] of Object.entries(data)) geometry.setAttribute(key,new THREE.Float32BufferAttribute(arr,key==='chip'||key==='piece'?1:3));
  geometry.setAttribute('shapePosition',geometry.attributes.position);
  const shards=new ArtGlass({type:'fracture',geometry,quality,thickness:.14,edgeColor:'#b1aabb',roughness:.055});
  shards.material.defines={ORBIT_PIECES:1,PIECE_COUNT:parts.length};
  Object.assign(shards.material.uniforms,{uPiecePose:{value:parts.map(p=>p.matrix)},uInk:{value:new THREE.Color()},uVitrify:{value:0}});
  shards.frustumCulled=false;
  return {letters,parts,shards,face,edge};
}
