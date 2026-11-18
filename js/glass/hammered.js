// Smooth, overlapping elliptical tool marks. Neighbourhoods are evaluated
// during mesh construction; the surface needs no noise texture or shader loop.
export function hammerRelief(width,height) {
  const columns=6, pitch=width/columns, rows=Math.ceil(height/pitch);
  const marks=[];
  const jitter=n=>{const v=Math.sin(n*127.1+47.9)*43758.5453;return v-Math.floor(v);};
  for(let y=0;y<rows;y++) for(let x=0;x<columns;x++){
    const n=y*columns+x;
    marks.push({x:x+.19+.60*jitter(n),y:y+.19+.60*jitter(n+82),
      rx:.59+.28*jitter(n+31),ry:.58+.32*jitter(n+75),depth:.52+.48*jitter(n+18)});
  }
  return (x,y)=>{
    const px=(x+width/2)/pitch,py=(y+height/2)/pitch;
    const ix=Math.floor(px),iy=Math.floor(py);
    let relief=0;
    for(let j=Math.max(0,iy-1);j<=Math.min(iy+1,rows-1);j++){
      for(let k=Math.max(0,ix-1);k<=Math.min(ix+1,columns-1);k++){
        const m=marks[j*columns+k], dx=(px-m.x)/m.rx,dy=(py-m.y)/m.ry;
        const depth=Math.max(0,1-dx*dx-dy*dy);
        relief-=depth*depth*m.depth;
      }
    }
    return relief;
  };
}
