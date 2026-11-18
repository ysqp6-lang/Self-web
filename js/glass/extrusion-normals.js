import * as T from './vendor/three.module.min.js';

// ExtrudeGeometry duplicates vertices per triangle. Share curved shoulder normals
// while keeping the cut ends and the flat cap distinct.
export function smoothExtrusionEdges(geometry) {
  const {position,normal}=geometry.attributes;
  const adjacent=new Map();
  for(let i=geometry.groups[0].count;i<position.count;i++){
    const key=[position.getX(i),position.getY(i),position.getZ(i)]
      .map(v=>Math.round(v*1e5)).join('/');
    if(!adjacent.has(key)) adjacent.set(key,[]);
    adjacent.get(key).push(i);
  }
  for(const indices of adjacent.values()){
    const originals=indices.map(i=>new T.Vector3().fromBufferAttribute(normal,i));
    indices.forEach((index,i)=>{
      const sum=new T.Vector3();
      for(const direction of originals) if(direction.dot(originals[i])>.84) sum.add(direction);
      sum.normalize();
      normal.setXYZ(index,sum.x,sum.y,sum.z);
    });
  }
}
