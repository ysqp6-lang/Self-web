import * as T from './vendor/three.module.min.js';
import { ArtGlass } from './glass.js?v=card-contact';

const turn = 2 * Math.PI;
const pace = 1.78;
const startPhase = 3.63;

// The peak in the broken right edge makes the small offcut strike point-first.
// It has the same flute spacing as the big sheet and a shorter fracture lip.
const offcutProfile = {
  slices: [[0,-.35,-.20],[.27,-.47,.02],[.50,-.40,.48],[.62,-.24,.12],
    [.74,-.21,.09],[1,-.18,-.09]],
  tilt: -.20, ridge: .82
};

function cutWall(geometry) {
  // BoxGeometry group 1 is the original -X side. These triangles already
  // include the real notch, bevel and receding back lip of the finished mesh.
  const side = geometry.groups[1], indices = geometry.index;
  const pos = geometry.attributes.position, wall = [];
  for (let i = side.start; i < side.start + side.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(pos,indices.getX(i));
    const b = new T.Vector3().fromBufferAttribute(pos,indices.getX(i+1)).sub(a);
    const c = new T.Vector3().fromBufferAttribute(pos,indices.getX(i+2)).sub(a);
    const det = b.y*c.z-b.z*c.y;
    if (Math.abs(det)>1e-9) wall.push({a,b,c,inv:1/det});
  }
  return wall;
}

function strikingEdge(geometry) {
  // Keep the actual through-thickness ridge vertices at the protruding tip.
  // Adjacent rows of this wedge recede much farther than its maximum tilt.
  const pos = geometry.attributes.position, edge = [];
  geometry.computeBoundingBox();
  const threshold = geometry.boundingBox.max.x-.022;
  for(let i=0;i<pos.count;i++) {
    if (pos.getX(i)<threshold) continue;
    const p = new T.Vector3().fromBufferAttribute(pos,i);
    if (!edge.some(q=>q.distanceToSquared(p)<.000035)) edge.push(p);
  }
  return edge;
}

function wallGap(wall,p) {
  let nearest = Infinity;
  for (const {a,b,c,inv} of wall) {
    const dy=p.y-a.y,dz=p.z-a.z;
    const u=(dy*c.z-dz*c.y)*inv;
    const v=(b.y*dz-b.z*dy)*inv;
    if(u>=0 && v>=0 && u+v<=1) nearest=Math.min(nearest,a.x+u*b.x+v*c.x-p.x);
  }
  return nearest;
}

// A 30–70 px offcut preserves the original flute phase and cut-surface
// normals with a smaller grid. Sample the actual generated sheet vertices.
function simplifyOffcut(source) {
  const p=source.parameters;
  const compact=new T.BoxGeometry(p.width,p.height,p.depth,32,12,3);
  compact.setAttribute('shapePosition',new T.BufferAttribute(new Float32Array(compact.attributes.position.count*3),3));
  let src=0,dst=0;
  for(const [across,down] of [
    ['depthSegments','heightSegments'],['depthSegments','heightSegments'],
    ['widthSegments','depthSegments'],['widthSegments','depthSegments'],
    ['widthSegments','heightSegments'],['widthSegments','heightSegments']
  ]) {
    const nx=compact.parameters[across],ny=compact.parameters[down];
    for(let y=0;y<=ny;y++){
      const row=src+(p[across]+1)*Math.round(y*p[down]/ny);
      for(let x=0;x<=nx;x++,dst++) {
        const index=row+Math.round(x*p[across]/nx);
        for(const name of ['position','normal','shapePosition'])
          compact.attributes[name].copyAt(dst,source.attributes[name],index);
      }
    }
    src+=(p[across]+1)*(p[down]+1);
  }
  source.dispose();
  return compact;
}

export function attachOffcut(parent, mobile) {
  const chip = new ArtGlass({
    type:'fluted',quality:'low',profile:offcutProfile,width:.41,height:.60,
    thickness:.087,fluteDensity:7,fluteDepth:.008,bevel:.004,
    opacity:parent.options.opacity,roughness:parent.options.roughness,
    refractionStrength:parent.options.refractionStrength
  });
  chip.geometry=simplifyOffcut(chip.geometry);
  chip.name='Fluted offcut';
  // The pair shares one background/depth capture and one layer. Each solid
  // still uses its own normal matrix, local flute coordinates and thickness.
  const u=chip.material.uniforms, source=parent.material.uniforms;
  for (const key of ['uColor','uDepth','uHasFilteredDepth','uFilteredDepth','uResolution','uProjection','uInverseView',
    'uNear','uFar','uDark','uBackground','uTraceDistance']) u[key]=source[key];
  const viewMatrix=new T.Matrix4();
  chip.onBeforeRender=(_renderer,_scene,camera)=>{
    viewMatrix.multiplyMatrices(camera.matrixWorldInverse,chip.matrixWorld);
    u.uBackNormal.value.set(0,0,1).transformDirection(viewMatrix);
    u.uNormalMatrix.value.getNormalMatrix(viewMatrix);
    u.uThicknessScale.value=Math.hypot(viewMatrix.elements[8],viewMatrix.elements[9],viewMatrix.elements[10]);
  };
  // Include the secondary solid in the compound layer's coarse culling bound.
  parent.geometry.computeBoundingSphere();
  parent.geometry.boundingSphere.radius=Math.max(1.48,parent.geometry.boundingSphere.radius);
  parent.add(chip);
  const disposeParent=parent.dispose.bind(parent);
  parent.dispose=()=>{chip.dispose();disposeParent();};

  const wall=cutWall(parent.geometry), tip=strikingEdge(chip.geometry);
  const point=new T.Vector3();
  function rest(phase) {
    const sn=Math.sin(phase), cs=Math.cos(phase);
    chip.position.set(-.773+.184*cs, .076+.28*sn, .018+.106*sn);
    chip.rotation.set(.07+.14*sn,.025+.21*sn,-.12+.21*Math.sin(phase-.33));
  }
  function clearance() {
    let gap=Infinity;
    for (const p of tip) {
      point.copy(p).applyQuaternion(chip.quaternion).add(chip.position);
      gap=Math.min(gap,wallGap(wall,point));
    }
    return gap;
  }
  const gapAt = phase=>{rest(phase);return clearance();};

  // Locate incoming contacts once on the shared local curve. The finite YZ
  // triangles reject silhouettes that overlap while passing in different depths.
  const hits=[];
  const samples=112;
  let prev=gapAt(0);
  for(let i=1;i<=samples;i++){
    const phase=turn*i/samples,gap=gapAt(phase);
    if(prev>0 && gap<=0){
      let l=turn*(i-1)/samples,r=phase;
      for(let j=0;j<13;j++){
        const mid=(l+r)/2;
        if(gapAt(mid)>0) l=mid; else r=mid;
      }
      const normalSpeed=(gapAt(l-.002)-gapAt(r+.002))/(r+.002-l+.002);
      if(Number.isFinite(normalSpeed) && normalSpeed>0) hits.push({phase:r,speed:normalSpeed});
    }
    prev=gap;
  }

  return (clock,perturbChip)=>{
    const phase=T.MathUtils.euclideanModulo(clock*pace+startPhase,turn);
    rest(phase);
    let recoil=0,spin=0;
    for(const hit of hits) {
      const age=T.MathUtils.euclideanModulo(phase-hit.phase,turn);
      // The initial separating velocity comes from the measured incident
      // normal speed. The lighter offcut carries most of the angular response.
      const settle=1-T.MathUtils.smoothstep(age,3,5.2);
      recoil+=1.85*hit.speed*age*Math.exp(-age*1.03)*settle;
      spin+=hit.speed*2.8*Math.exp(-age*2.8)*Math.sin(age*7.3)*settle;
    }
    const response=mobile?.77:1;
    chip.position.x-=recoil;
    chip.rotation.z-=spin*response;
    if(perturbChip)perturbChip(chip);
    const gap=clearance();
    if(gap<0)chip.position.x+=gap;
    parent.translateX(recoil*.17*parent.scale.x);
    parent.rotateZ(spin*.19*response);
  };
}
