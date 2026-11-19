import * as T from './vendor/three.module.min.js';
import { glyphOutlines } from './glyph-cuts.js';

export function createSatinKGeometry() {
  // Keep the original face contour and its .012 outer lip. The shoulder and
  // two rear cuts lie completely inside that footprint on every stroke.
  const points = glyphOutlines.find(({glyph}) => glyph === 'K').loops[0]
    .map(([x, y]) => new T.Vector2(x, y));
  const center = new T.Box2().setFromPoints(points).getCenter(new T.Vector2());
  points.forEach(point => point.sub(center));
  if (T.ShapeUtils.isClockWise(points)) points.reverse();
  const count = points.length;
  const outward = points.map((p, i) => {
    const tangent = points[(i + 1) % count].clone().sub(p).normalize();
    return new T.Vector2(tangent.y, -tangent.x);
  });
  const miters = outward.map((next, i) => {
    const prev = outward[(i + count - 1) % count];
    const bisector = prev.clone().add(next).divideScalar(1 + prev.dot(next));
    // Matches the miter cap of the Three.js letter extrusion at sharp corners.
    return bisector.clampLength(0, Math.SQRT2);
  });
  const ring = (offset, z, leanX = 0, leanY = 0) => points.map((p, i) => {
    let cutY = miters[i].y;
    if (offset < 0) {
      // The samples either side of the upper terminal are shorter than the
      // rear inset. Carry them into the cut together to keep their order.
      const end = T.MathUtils.smoothstep(p.y, .64, .94) * T.MathUtils.smoothstep(p.x, .09, .23);
      cutY = T.MathUtils.lerp(cutY, 1, end);
    }
    return new T.Vector3(p.x + offset * miters[i].x, p.y + offset * cutY, z + leanX * p.x + leanY * p.y);
  });
  const rings = [
    ring(-.073, -.339),                // rear cap
    ring(-.046, -.277, .033, .034),    // back chamfer
    ring(.012, -.063, .12, .105),      // break from the wall to the oblique cut
    ring(.012, .312),                  // outer rim
    ring(0, .339)                      // original front cap
  ];

  const positions = [], normals = [], indices = [];
  function vertex(p, n) {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
  }
  function cap(outline, front) {
    const start = positions.length / 3;
    const normal = new T.Vector3(0, 0, front ? 1 : -1);
    const planar = outline.map(p => new T.Vector2(p.x, p.y));
    outline.forEach(p => vertex(p, normal));
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(planar, [])) {
      indices.push(start + a, start + (front ? b : c), start + (front ? c : b));
    }
  }
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);

  // Soften adjacent faces only along a continuous drawn curve. Keep genuine
  // stroke corners and the changes of cutting plane sharp.
  function cornerNormal(face, neighbor) {
    return face.dot(neighbor) > .85 ? face.clone().add(neighbor).normalize() : face;
  }
  for (let level = 1; level < rings.length; level++) {
    const back = rings[level - 1], front = rings[level];
    const faces = back.map((p, i) => {
      const j = (i + 1) % count;
      const tangent = back[j].clone().sub(p).add(front[j]).sub(front[i]);
      const rise = front[i].clone().sub(p).add(front[j]).sub(back[j]);
      return tangent.cross(rise).normalize();
    });
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count, start = positions.length / 3;
      const left = cornerNormal(faces[i], faces[(i + count - 1) % count]);
      const right = cornerNormal(faces[i], faces[j]);
      vertex(back[i], left); vertex(back[j], right);
      vertex(front[j], right); vertex(front[i], left);
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
