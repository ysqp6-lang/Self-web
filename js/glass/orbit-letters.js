import * as THREE from './vendor/three.module.min.js';
import { ArtGlass } from './glass.js?v=card-contact';
import { smoothExtrusionEdges } from './extrusion-normals.js';
import { fitShardCollider } from './shard-contacts.js?v=free-glass';
import { fractureSolid } from './fracture-solid.js';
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

export function letterGeometry(loops, depth=.14) {
  const box=bounds(loops[0]), center=box.getCenter(new THREE.Vector2());
  const geometry=new THREE.ExtrudeGeometry(shape(loops),{depth,bevelThickness:.019,bevelSize:.012,bevelSegments:4});
  geometry.translate(-center.x,-center.y,-depth/2);
  return {geometry,center,height:box.max.y-box.min.y};
}

export function createKGeometry() {
  const solid=letterGeometry(glyphOutlines.find(({glyph})=>glyph==='K').loops,.64);
  smoothExtrusionEdges(solid.geometry);
  return solid;
}

export function createKInk(reveal=0) {
  return new THREE.ShaderMaterial({
    uniforms:{reveal:{value:reveal}},
    vertexShader:`varying vec3 viewNormal; varying float edge;
      void main(){
        viewNormal=normalMatrix*normal;
        edge=1.-abs(normal.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec3 viewNormal; varying float edge; uniform float reveal;
      void main(){
        float light=.5+.5*dot(normalize(viewNormal),normalize(vec3(.62,.76,.20)));
        float ink=mix(.010,.084,light*light)*edge*reveal;
        gl_FragColor=vec4(vec3(ink),1.);
      }`
  });
}

export function makeLetters(scene, quality, finishedK) {
  // Vertex weights keep both caps pure black; only the bevel and cut sides
  // receive a little neutral light as the letters turn away from the cover.
  const black = new THREE.MeshBasicMaterial({color:0x000000,vertexColors:true});
  const kInk=finishedK?.material ?? createKInk();
  const letters=glyphOutlines.map(({glyph,loops})=>{
    if(glyph==='K' && finishedK) {
      const box=bounds(loops[0]);
      scene.add(finishedK);
      return {glyph,mesh:finishedK,center:box.getCenter(new THREE.Vector2()),height:box.max.y-box.min.y};
    }
    const {geometry,center,height}=glyph==='K' ? createKGeometry() : letterGeometry(loops);
    if(glyph!=='K') {
      const normals=geometry.attributes.normal, weights=new Float32Array(normals.count*3);
      for(let i=0;i<normals.count;i++){
        const edge=1-Math.abs(normals.getZ(i));
        weights.fill(edge,i*3,i*3+3);
      }
      geometry.setAttribute('color',new THREE.BufferAttribute(weights,3));
    }
    const mesh=new THREE.Mesh(geometry,glyph==='K'?kInk:black);scene.add(mesh);
    return {glyph,mesh,center,height};
  });
  const data={position:[],normal:[],piece:[],chip:[]}, parts=[];
  for (const {glyph,loops} of glyphCuts.filter(p=>p.glyph!=='K')) {
    const li=letters.findIndex(l=>l.glyph===glyph), letter=letters[li];
    const center=bounds(loops[0]).getCenter(new THREE.Vector2());
    const id=parts.length;
    const geo=fractureSolid(shape(loops),glyphOutlines[li].loops,.14);
    const pos=geo.attributes.position, normal=geo.attributes.normal;
    const firstVertex=data.position.length;
    const span=bounds(loops[0]).getSize(new THREE.Vector2());
    const slopeX=.042*Math.cos(id*2.1)/span.x, slopeY=.039*Math.sin(id*1.2)/span.y;
    const n=new THREE.Vector3(), cutBounds=new THREE.Box3(), vertex=new THREE.Vector3();
    for(let j=0;j<pos.count;j++) {
      const dx=pos.getX(j)-center.x,dy=pos.getY(j)-center.y,z=pos.getZ(j);
      const front=z/.14,delta=dx*slopeX+dy*slopeY;
      const nz=normal.getZ(j)/(1+delta/.14);
      n.set(normal.getX(j)-nz*front*slopeX,normal.getY(j)-nz*front*slopeY,nz).normalize();
      vertex.set(dx,dy,z-.07+delta*front); cutBounds.expandByPoint(vertex);
      data.position.push(vertex.x,vertex.y,vertex.z); data.normal.push(n.x,n.y,n.z);
      data.piece.push(id); data.chip.push(geo.attributes.chip.getX(j));
    }
    parts.push({letter:li, cutBounds, collider:fitShardCollider(loops[0],center,data.position,firstVertex),
      local:new THREE.Vector3(center.x-letter.center.x,center.y-letter.center.y,0),
      matrix:new THREE.Matrix4(),radius:Math.hypot(span.x/2+.01,span.y/2+.01,.12), radial:id*2.39996+.21, id});
    geo.dispose();
  }
  const geometry=new THREE.BufferGeometry();
  for(const [key,arr] of Object.entries(data)) geometry.setAttribute(key,new THREE.Float32BufferAttribute(arr,key==='chip'||key==='piece'?1:3));
  geometry.setAttribute('shapePosition',geometry.attributes.position);
  const shards=new ArtGlass({type:'fracture',geometry,quality,thickness:.14,edgeColor:'#b1aabb',roughness:.055});
  shards.material.defines={ORBIT_PIECES:1,PIECE_COUNT:parts.length};
  Object.assign(shards.material.uniforms,{uPiecePose:{value:parts.map(p=>p.matrix)},uPieceGlass:{value:new Float32Array(parts.length).fill(-1)},uLetterSide:{value:black.color}});
  shards.frustumCulled=false;
  return {letters,parts,shards,black,kInk};
}
