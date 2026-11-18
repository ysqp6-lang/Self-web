import * as THREE from './vendor/three.module.min.js';

// The polished table has a shallow convex crown. Each perimeter facet has its
// own vertices so its plane meets its neighbour at a crisp, optically active edge.
export const crownSlope = .39;

export function cutLens({ width, height, thickness, bevel }) {
  const outline = [[-.50,-.20],[-.34,-.46],[.28,-.43],[.49,-.23],[.46,.19],[.25,.36],[-.12,.49],[-.47,.30]];
  const position = [], normal = [], index = [], planes = [];
  const inset = THREE.MathUtils.clamp(.050 + .85*bevel / Math.min(width,height), .073, .24);
  function ringPoint(i, radius, level) {
    const [x,y] = outline[i];
    return new THREE.Vector3(width*x*radius, height*y*radius, thickness*level);
  }
  function polygon(points, normals) {
    const start = position.length / 3;
    const face = new THREE.Triangle(...points.slice(0,3)).getNormal(new THREE.Vector3());
    points.forEach((p,i) => {position.push(...p.toArray()); normal.push(...(normals?.[i] || face).toArray());});
    for (let i=1; i<points.length-1; i++) index.push(start,start+i,start+i+1);
  }
  function crown(i,r) {
    const p = ringPoint(i,r,0);
    const a = p.x / width, b = p.y / height;
    p.z = thickness*(.62 + crownSlope*a - .96*(a*a+b*b));
    return { p, n:new THREE.Vector3((1.92*a-crownSlope)*thickness/width,1.92*thickness*b/height,1).normalize() };
  }
  const outer = 1-inset;
  for (let i=0; i<outline.length; i++) {
    const j = (i+1)%outline.length;
    for (let k=0; k<5; k++) {
      const a = k*outer/5, b = (k+1)*outer/5;
      const patch = k ? [crown(i,a),crown(i,b),crown(j,b),crown(j,a)] : [crown(i,0),crown(i,b),crown(j,b)];
      polygon(patch.map(v=>v.p),patch.map(v=>v.n));
    }
    const topA=crown(i,outer).p, topB=crown(j,outer).p;
    const shoulderA=ringPoint(i,1,.14), shoulderB=ringPoint(j,1,.14);
    const beltA=ringPoint(i,1,-.13), beltB=ringPoint(j,1,-.13);
    const baseA=ringPoint(i,.89,-.5), baseB=ringPoint(j,.89,-.5);
    const bands=[[topA,shoulderA,shoulderB,topB],[shoulderA,beltA,beltB,shoulderB],[beltA,baseA,baseB,beltB]];
    const normals=bands.map(quad=>new THREE.Triangle(...quad.slice(0,3)).getNormal(new THREE.Vector3()));
    bands.forEach((quad,k) => {
      const n=normals[k];
      planes.push(new THREE.Vector4(n.x,n.y,n.z,n.dot(quad[0])));
      // Retain planar cuts, with a narrow polish at each shoulder transition.
      const [a,b,c,d]=quad;
      const ab=a.clone().lerp(b,.055), dc=d.clone().lerp(c,.055);
      const ba=b.clone().lerp(a,.055), cd=c.clone().lerp(d,.055);
      const above=k ? normals[k-1] : crown(i,outer).n;
      const below=k<2 ? normals[k+1] : new THREE.Vector3(0,0,-1);
      const upper=n.clone().add(above).normalize(), lower=n.clone().add(below).normalize();
      polygon([a,ab,dc,d],[upper,n,n,upper]);
      polygon([ab,ba,cd,dc],[n,n,n,n]);
      polygon([ba,b,c,cd],[n,lower,lower,n]);
    });
    polygon([new THREE.Vector3(0,0,-thickness*.5),baseB,baseA]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  geo.setAttribute('shapePosition',geo.attributes.position);
  planes.push(new THREE.Vector4(0,0,-1,thickness*.5));
  geo.userData.exitPlanes=planes;
  geo.computeBoundingSphere();
  return geo;
}
