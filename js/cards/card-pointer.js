import { Matrix4, Ray, Vector3 } from '../glass/vendor/three.module.min.js';

const inverse = new Matrix4();
const local = new Ray();
const point = new Vector3();

// Both card faces are unit squares before the card's aspect and pose are applied.
export function projectCardPointer(ray, matrix, aspect, uv) {
  local.copy(ray).applyMatrix4(inverse.copy(matrix).invert());
  const dz = local.direction.z;
  if (Math.abs(dz) < 1e-7) return Infinity;
  const distance = ((dz < 0 ? .0095 : -.0095) - local.origin.z) / dz;
  if (distance < 0) return Infinity;
  local.at(distance, point);
  const radius = .062 * Math.min(aspect, 1);
  const dx = Math.max(0, (Math.abs(point.x) - .5) * aspect + radius);
  const dy = Math.max(0, Math.abs(point.y) - .5 + radius);
  if (dx * dx + dy * dy > radius * radius) return Infinity;
  uv.set(.5 + (dz < 0 ? point.x : -point.x), .5 + point.y);
  return point.applyMatrix4(matrix).distanceTo(ray.origin);
}
