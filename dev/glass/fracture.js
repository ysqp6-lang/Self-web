import * as THREE from '../../js/glass/vendor/three.module.min.js';
import { ArtGlass } from '../../js/glass/glass.js';
import { fractureSolid } from '../../js/glass/fracture-solid.js';
import { glyphCuts, glyphOutlines } from '../../js/glass/glyph-cuts.js';

function contour(path, points) {
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  path.closePath();
  return path;
}

// The seams partition the original glyphs. Rigid per-piece transforms keep their
// curvature and letter counters intact while all shards share one glass pass.
export class LetterFracture extends ArtGlass {
  constructor(options = {}) {
    const depth = options.thickness ?? .205;
    const buffers = { position:[], normal:[], pivot:[], flight:[], spin:[], spread:[], anchor:[] };
    const glyphBounds = new Map();
    for (const { glyph, loops } of glyphCuts) {
      const bounds = glyphBounds.get(glyph) || new THREE.Box2();
      for (const [x,y] of loops[0]) bounds.expandByPoint(new THREE.Vector2(x,y));
      glyphBounds.set(glyph,bounds);
    }
    glyphCuts.forEach(({ glyph, loops },i) => {
      const shape = contour(new THREE.Shape(),loops[0]);
      shape.holes = loops.slice(1).map(points=>contour(new THREE.Path(),points));
      const geo = fractureSolid(shape,glyphOutlines.find(letter=>letter.glyph===glyph).loops,depth);
      geo.computeBoundingBox();
      const center = geo.boundingBox.getCenter(new THREE.Vector3());
      const glyphCenter = glyphBounds.get(glyph).getCenter(new THREE.Vector2());
      const letter = 'Kysoul'.indexOf(glyph), held = letter===0;
      const side = center.y >= glyphCenter.y ? 1 : -1;
      const flight = held ? [0,0,0] : [
        (center.x-glyphCenter.x)*1.5 + .26*Math.sin(i*2.6),
        (center.y-glyphCenter.y)*1.35 + side*(.32+.28*Math.sin(i*.8)),
        .10 + .69*Math.sin(i*2.14),
      ];
      const spin = held ? [0,0,0] : [
        .22+1.22*Math.sin(i*1.23), .15+1.46*Math.cos(i*2.28), .73*Math.sin(i*2.87),
      ];
      // A fracture has a slightly skewed polished face and a flat reverse.
      // Varying its local thickness makes the shard bend the photograph even
      // when seen face-on. The opening word keeps its exact XY silhouette.
      const size=geo.boundingBox.getSize(new THREE.Vector3());
      const slopeX=held?0:depth*.54*Math.cos(i*2.1)/size.x;
      const slopeY=held?0:depth*.47*Math.sin(i*1.17)/size.y;
      const faceNormal=new THREE.Vector3();
      for (let j=0; j<geo.attributes.position.count; j++) {
        const p=geo.attributes.position, n=geo.attributes.normal;
        const x=p.getX(j), y=p.getY(j), z=p.getZ(j);
        const front=z/depth;
        const delta=(x-center.x)*slopeX+(y-center.y)*slopeY;
        const nz=n.getZ(j)/(1+delta/depth);
        faceNormal.set(n.getX(j)-nz*front*slopeX,n.getY(j)-nz*front*slopeY,nz).normalize();
        buffers.position.push(x,y,z+front*delta);
        buffers.normal.push(...faceNormal.toArray());
        buffers.pivot.push(center.x,center.y,center.z);
        buffers.flight.push(...flight); buffers.spin.push(...spin);
        buffers.spread.push(letter*.23); buffers.anchor.push(held ? 1 : 0);
      }
      geo.dispose();
    });
    const geometry = new THREE.BufferGeometry();
    for (const [key, values] of Object.entries(buffers)) {
      geometry.setAttribute(key,new THREE.Float32BufferAttribute(values,['spread','anchor'].includes(key)?1:3));
    }
    geometry.setAttribute('shapePosition',geometry.attributes.position);
    super({ ...options, type:'fracture', geometry, thickness:depth, edgeColor:'#9aaeb6' });
    this.frustumCulled=false;
    this.material.defines={ LETTER_GLASS:1 };
    Object.assign(this.material.uniforms,{uSpread:{value:0},uBurst:{value:0},uLetterGlass:{value:0}});
    this.position.set(-.22,.05,.66);
  }
  setProgress(progress) {
    const u = this.material.uniforms;
    u.uSpread.value = THREE.MathUtils.smoothstep(progress,0,.32);
    const burst = THREE.MathUtils.clamp((progress-.32)/.68,0,1);
    u.uBurst.value = 1-Math.pow(1-burst,2.1);
    u.uLetterGlass.value = THREE.MathUtils.smoothstep(progress,.30,.58);
  }
}
