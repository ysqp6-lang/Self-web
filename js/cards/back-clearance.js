import { MathUtils, Matrix4, Vector2, Vector3 } from '../glass/vendor/three.module.min.js';

const cross = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const byXY = (a,b) => a.x-b.x || a.y-b.y;

// The bevel can extend beyond either printed face. Keep its projected outline
// intact at steep tilts, including the portion beyond the edge of the viewport.
export function convexOutline(points,hull) {
  points.sort(byXY);
  hull.length=0;
  for(const p of points) {
    while(hull.length>=2 && cross(hull[hull.length-2],hull[hull.length-1],p)<=0) hull.pop();
    hull.push(p);
  }
  const lower=hull.length;
  for(let i=points.length-2;i>=0;i--) {
    const p=points[i];
    while(hull.length>lower && cross(hull[hull.length-2],hull[hull.length-1],p)<=0) hull.pop();
    hull.push(p);
  }
  hull.pop();
}

export function createBackClearance(camera) {
  const cache=new WeakMap(), active=[];
  const center=new Vector3(),normal=new Vector3(),sight=new Vector3(),point=new Vector3();
  const clip=new Matrix4();
  return {
    update(works,clock,width,height) {
      active.length=0;
      for(let index=0;index<works.length;index++) {
        const card=works[index].mesh,offset=clock-index;
        if(!card.visible || offset>=0) continue;
        center.setFromMatrixPosition(card.matrixWorld);
        normal.setFromMatrixColumn(card.matrixWorld,2).normalize();
        sight.subVectors(camera.position,center).normalize();
        const facing=normal.dot(sight);
        const weight=1-MathUtils.smoothstep(facing,.05,.65);
        if(!weight) continue;
        let state=cache.get(card);
        if(!state) {
          const rim=card.userData.stockGeometry.attributes.position;
          const projected=Array.from({length:rim.count},()=>new Vector2());
          state={card,rim,projected,sorted:projected.slice(),hull:[]};
          cache.set(card,state);
        }
        clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(card.matrixWorld);
        let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
        const world=card.matrixWorld.elements;
        state.farZ=Infinity;
        for(let i=0;i<state.rim.count;i++) {
          point.fromBufferAttribute(state.rim,i);
          const z=world[2]*point.x+world[6]*point.y+world[10]*point.z+world[14];
          state.farZ=Math.min(state.farZ,z);
          point.applyMatrix4(clip);
          const x=(1+point.x)*width*.5,y=(1-point.y)*height*.5;
          state.projected[i].set(x,y);
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        const offscreen=Math.max(0,-right,left-width,-bottom,top-height);
        state.weight=weight*(1-MathUtils.smoothstep(offscreen,0,.18*Math.min(width,height)));
        if(!state.weight) continue;
        state.left=left;state.right=right;state.top=top;state.bottom=bottom;
        convexOutline(state.sorted,state.hull);
        active.push(state);
      }
      return active;
    }
  };
}
