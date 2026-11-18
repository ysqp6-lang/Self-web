import { ArtGlass } from './glass.js';

// Each path is in viewport fractions (X/Y) and scene depth (Z). The near
// corners brush a work's edge while the far sections pass behind the pictures.
const passes = [
  { interval:[-1.70,.93], size:[1.22,2.25], ribs:17, tilt:-.19,
    path:[[.08,.71,-.6],[.13,.38,1.5],[.46,.28,3.2],[.24,.09,2.0]] },
  { interval:[-1.26,1.82], size:[1.52,1.08], ribs:19, tilt:.36,
    path:[[.95,.28,-1.9],[.72,.39,-.8],[.77,.68,1.4],[.89,.85,2.6]] },
  { interval:[.00,2.16], size:[1.28,1.84], ribs:15, tilt:.22,
    path:[[.30,.95,-1.15],[.40,.83,1.2],[.36,.66,3.6],[.12,.41,1.8]] },
  { interval:[.94,3.45], size:[1.74,1.39], ribs:23, tilt:-.30,
    path:[[.85,.10,-.9],[.75,.22,1.65],[.58,.34,3.4],[.83,.49,1.2]] },
  { interval:[1.85,4.45], size:[1.16,2.0], ribs:16, tilt:-.09,
    path:[[.14,.22,-1.5],[.16,.51,.4],[.48,.79,3.4],[.22,.92,2.5]] },
];

export function createReeds(quality) {
  return passes.map(({size:[width,height],ribs})=>new ArtGlass({
    type:'fluted',width,height,quality,fluteDensity:ribs,thickness:.14,
    fluteDepth:.0115*width/1.4,bevel:.035,roughness:.032,refractionStrength:.62,
  }));
}

export function poseReeds(reeds,clock,entrance,time,view) {
  for (let i=0;i<reeds.length;i++) {
    const mesh=reeds[i], rail=passes[i];
    const [start,end]=rail.interval;
    const t=(clock-start)/(end-start);
    mesh.visible=entrance>.004 && t>0 && t<1 && (!view.mobile || i!==1);
    if(!mesh.visible) continue;
    const s=1-t, [a,b,c,d]=rail.path;
    const along=axis=>s*s*s*a[axis]+3*s*s*t*b[axis]+3*s*t*t*c[axis]+t*t*t*d[axis];
    const z=along(2);
    mesh.position.set(view.worldX(along(0)*view.width,z),view.worldY(along(1)*view.height,z),z);
    mesh.rotation.set(.13*Math.cos(time*.72+i),.32*Math.sin(i+3.6*t)-.23,
      rail.tilt+.16*Math.sin(i+2.7*t));
    mesh.scale.setScalar(view.mobile?.56:1);
    const fade=Math.min(1,t/.17,s/.19);
    mesh.material.uniforms.uOpacity.value=entrance*.91*fade*fade*(3-2*fade);
  }
}
