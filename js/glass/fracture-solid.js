import * as T from './vendor/three.module.min.js';

function distanceToOutline(x,y,outline) {
  let closest=Infinity;
  for(const ring of outline) {
    for(let i=0;i<ring.length;i++) {
      const [ax,ay]=ring[i], [bx,by]=ring[(i+1)%ring.length];
      const dx=bx-ax, dy=by-ay;
      const t=T.MathUtils.clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy || 1),0,1);
      closest=Math.min(closest,(x-ax-t*dx)**2+(y-ay-t*dy)**2);
    }
  }
  return Math.sqrt(closest);
}

// Each side of a shared seam samples the same displacement in letter space.
// The front is the original lettering. Through its thickness the crack changes
// direction twice, leaving broad angled cleavage faces and a narrow ledge.
export function fractureSolid(shape, outline, depth) {
  const geo=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,steps:3});
  const pos=geo.attributes.position, originalNormal=geo.attributes.normal;
  const chips=new Float32Array(pos.count), offsets=new Map();
  for(let tri=0;tri<pos.count;tri+=3) {
    if(Math.abs(originalNormal.getZ(tri))<.5) {
      const x=(pos.getX(tri)+pos.getX(tri+1)+pos.getX(tri+2))/3;
      const y=(pos.getY(tri)+pos.getY(tri+1)+pos.getY(tri+2))/3;
      if(distanceToOutline(x,y,outline)>.006) chips.fill(1,tri,tri+3);
    }
  }
  const shear=[.34,.03,.27,0], turn=[-.06,.10,.03,0];
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),y=pos.getY(i),level=Math.round(pos.getZ(i)/depth*3);
    const key=x+','+y;
    let slip=offsets.get(key);
    if(!slip) {
      const amount=T.MathUtils.smoothstep(distanceToOutline(x,y,outline),.001,.067)*depth;
      const angle=4.2*x+3.3*y+.7*Math.sin(8*y);
      slip=[amount*Math.cos(angle),amount*Math.sin(angle)];
      offsets.set(key,slip);
    }
    const along=shear[level], across=turn[level];
    pos.setXY(i,x+slip[0]*along-slip[1]*across,y+slip[1]*along+slip[0]*across);
  }
  geo.computeVertexNormals();
  geo.setAttribute('chip',new T.BufferAttribute(chips,1));
  return geo;
}
