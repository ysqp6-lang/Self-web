import * as T from '../glass/vendor/three.module.min.js';
import { glyphOutlines } from '../glass/glyph-cuts.js';

const TAU = Math.PI * 2;
const library = new Map();

function canvasTexture(canvas) {
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  return map;
}

function drawWordmark(ctx, x, y, width) {
  const scale = width / 7.28;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, -scale);
  ctx.translate(3.637, -1.214);
  ctx.fillStyle = '#0000fa';
  for (const letter of glyphOutlines) {
    ctx.beginPath();
    for (const ring of letter.loops) {
      ctx.moveTo(...ring[0]);
      for (const xy of ring.slice(1)) ctx.lineTo(...xy);
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  ctx.restore();
}

// An engraved relief plate. Its longitudinal cuts follow a folded ribbon in
// three dimensions. Sorting their facets leaves proper occlusion at the fold.
// Red records relief, green records grating direction, blue is silver ink.
function engrave(ctx, w, h, portrait) {
  const turns = 200, bands = 46, grid = [], quads = [];
  let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
  for (let i=0; i<=turns; i++) {
    const u=TAU*i/turns, cu=Math.cos(u), su=Math.sin(u);
    const row=[];
    for (let j=0; j<=bands; j++) {
      const t=j/bands*2-1;
      const twist=u*.5+(portrait?.56:-.30)+.26*Math.sin(2*u);
      const radius=1+.44*t*Math.cos(twist);
      const x=radius*cu*(1+.12*Math.cos(u-.3));
      const y=radius*su;
      const z=.52*t*Math.sin(twist)+.52*Math.sin(2*u+.48)+.10*Math.cos(3*u)-.09*t*t;
      const yy=y*.72-z*.70, depth=z*.72+y*.70;
      const angle=portrait?-1.01:-.43, c=Math.cos(angle), s=Math.sin(angle);
      const p=[x*c-yy*s, x*s+yy*c, depth];
      row.push(p);minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);
      minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);
    }
    grid.push(row);
  }
  for(let i=0;i<turns;i++)for(let j=0;j<bands;j++){
    const a=grid[i][j], b=grid[i+1][j], c=grid[i+1][j+1], d=grid[i][j+1];
    quads.push({a,b,c,d,z:a[2]+b[2]+c[2]+d[2],j});
  }
  quads.sort((a,b)=>a.z-b.z);
  const scale=Math.min(w*(portrait?.87:.84)/(maxX-minX),h*(portrait?.69:.78)/(maxY-minY));
  const cx=w*(portrait?.50:.59)-(maxX+minX)*scale/2;
  const cy=h*(portrait?.525:.515)-(maxY+minY)*scale/2;
  ctx.save();ctx.translate(cx,cy);ctx.scale(scale,scale);
  ctx.lineJoin='round';ctx.lineWidth=.6/scale;
  for(const {a,b,c,d,j} of quads){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    let nx=dy*(d[2]-a[2])-dz*(d[1]-a[1]);
    let ny=dz*(d[0]-a[0])-dx*(d[2]-a[2]);
    let nz=dx*(d[1]-a[1])-dy*(d[0]-a[0]);
    const n=Math.hypot(nx,ny,nz)*Math.sign(nz||1)||1;
    nx/=n;ny/=n;nz/=n;
    const light=.52*nx-.48*ny+.56*nz;
    const relief=Math.round(42+173*(.5+.5*light)*(j%2?.72:1));
    const axis=Math.round(25+202*(.5+.5*dx*dy*2/(dx*dx+dy*dy+.00001)));
    ctx.fillStyle=ctx.strokeStyle='rgb('+relief+','+axis+',0)';
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.lineTo(d[0],d[1]);ctx.closePath();
    ctx.fill();ctx.stroke();
    // Fine recessed lines survive at the larger display scale and naturally
    // filter out through the texture's mip chain in the portfolio orbit.
    if (j%2===0) {
      ctx.strokeStyle='rgb('+Math.round(relief*.44)+','+axis+',0)';
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    }
  }
  ctx.restore();
}

export function createCardArtwork({aspect=1.6}={}) {
  const portrait=aspect<1;
  const c=document.createElement('canvas');
  c.width=portrait?640:1024;c.height=portrait?1024:640;
  const w=c.width,h=c.height,ctx=c.getContext('2d'), margin=portrait?45:53;
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  engrave(ctx,w,h,portrait);
  drawWordmark(ctx,margin,portrait?54:47,portrait?220:224);
  // Small typography is part of the print and is visible on the reverse only.
  ctx.fillStyle='#0000aa';ctx.font='500 16px Helvetica, Arial, sans-serif';
  ctx.fillText('PORTFOLIO',margin,h-44);
  ctx.font='15px Menlo, monospace';ctx.fillText('2026',margin+120,h-44);
  ctx.fillStyle='#000080';ctx.fillRect(margin+102,h-57,1,14);
  // A precision-printed index mark straddles the direction of the grating.
  ctx.fillStyle='#0000c0';ctx.beginPath();ctx.arc(w-margin-6,portrait?68:59,6,0,TAU);ctx.fill();
  ctx.strokeStyle='#000064';ctx.lineWidth=1;
  ctx.beginPath();ctx.arc(w-margin-6,portrait?68:59,11,0,TAU);ctx.stroke();
  const atlas=document.createElement('canvas');atlas.width=480;atlas.height=64;
  const ink=atlas.getContext('2d');ink.font='42px Menlo, monospace';
  ink.textAlign='center';ink.textBaseline='middle';ink.fillStyle='white';
  for(let i=0;i<10;i++)ink.fillText(String(i),i*48+24,34);
  const plate=canvasTexture(c),numbers=canvasTexture(atlas);
  return {plate,numbers,dispose(){plate.dispose();numbers.dispose();}};
}

function obtainArtwork(aspect) {
  const key=aspect<1?'portrait':'landscape';
  let entry=library.get(key);
  if(!entry){entry={art:createCardArtwork({aspect}),count:0};library.set(key,entry);}
  entry.count++;
  return {art:entry.art,release(){
    if(--entry.count===0){entry.art.dispose();library.delete(key);}
  }};
}

const foilVertex=`
  varying vec2 paper;
  varying vec3 sight;
  void main() {
    paper=uv;
    vec4 p=modelViewMatrix*vec4(position,1.);
    vec3 v=normalize(-p.xyz);
    sight=vec3(dot(normalize(modelViewMatrix[0].xyz),v), dot(normalize(modelViewMatrix[1].xyz),v), dot(normalMatrix*normal,v)/length(normalMatrix*normal));
    gl_Position=projectionMatrix*p;
  }`;
const foilFragment=`
  uniform sampler2D plate, numbers;
  uniform vec2 digits;
  uniform float aspect,edition;
  varying vec2 paper;
  varying vec3 sight;
  float digit(vec2 uv,float id) {
    if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1)))) return 0.;
    return texture2D(numbers,vec2((id+uv.x)*.1,uv.y)).a;
  }
  mat2 rotate2(float a) {float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
  float inside(float distance) {
    float pixel=clamp(fwidth(distance),.0006,.065);
    return 1.-smoothstep(-pixel,pixel,distance);
  }
  float ruling(float phase) {
    float band=1.-smoothstep(.22,1.,fwidth(phase));
    return .5+.5*cos(phase*6.28318)*band;
  }
  // Each issue uses a different engraved die. These analytic plates keep
  // their silhouettes at thumbnail scale and require no extra image upload.
  vec2 engraving(vec2 uv,vec2 master){
    if(aspect<1. || edition<1.5) return master;
    vec2 p=(uv-vec2(.5))*vec2(aspect,1.);
    if(edition<2.5) {
      // Pleated sector. The flutes radiate from a single eccentric pivot.
      vec2 q=p-vec2(-.33,-.32);
      q.x*=.86;float a=atan(q.y,q.x),r=length(q);
      float outer=.735+.030*cos(5.*a);
      float boundary=max(max(.12-a,a-1.44),max(.13-r,r-outer));
      float fold=ruling(a*21.);
      return vec2(inside(boundary)*(.27+.36*r+.22*fold),.18+.58*fold);
    }
    if(edition<3.5) {
      // Two long strips return through short, sharply folded junctions.
      vec2 q=rotate2(.26)*(p-vec2(.04,0.));
      float x=q.x+.53;
      float t=clamp(x/1.08,0.,1.);
      float strip=.24-1.15*min(abs(t-.22),abs(t-.77));
      float across=(q.y-strip)/(.062+.039*t);
      float shape=max(abs(across)-1.,max(-x,x-1.08)*14.);
      float slope=step(.22,t)-step(.50,t)+step(.77,t);
      return vec2(inside(shape)*(.34+.21*slope+.23*(across*.5+.5)+.10*ruling(across*13.)),.14+.62*slope);
    }
    if(edition<4.5) {
      // Concentric grooves of an off-centre silver record, with a physical bore.
      vec2 q=rotate2(-.35)*(p-vec2(.16,-.005));
      q.x*=.86;float rad=length(q),a=atan(q.y,q.x);
      float band=inside(max(rad-.40,.072-rad));
      float gleam=.5+.5*cos(2.*a+sight.x*.85-sight.y*.48);
      return vec2(band*(.28+.40*gleam+.13*ruling(rad*71.)),.48+.42*cos(2.*a));
    }
    if(edition<5.5) {
      // Three foiled lamellae share an axis but bend to independent curvatures.
      vec2 q=rotate2(-.54)*(p-vec2(.065,-.015));
      vec2 mask=vec2(0.);
      for(int j=0;j<3;j++) {
        float layer=float(j);
        float bend=.072*sin(q.y*6.+layer*.62);
        float side=(q.x+.235*(1.-layer)-bend)/.096;
        float tip=1.-abs(q.y-layer*.045+.05)/.325;
        float shape=max(abs(side)-max(.06,tip*.76+.24),-tip);
        float cover=inside(shape);
        mask+=cover*vec2(.29+.22*clamp(side*.5+.5,0.,1.)+.12*layer+.13*ruling(side*15.),.19+.31*layer);
      }
      return mask;
    }
    if(edition<6.5) {
      // A ruled hourglass: straight threads connect two offset elliptic rims.
      vec2 q=rotate2(-.57)*(p-vec2(.11,0.));
      float t=q.y/.68+.5, width=.12+.27*pow(abs(2.*t-1.),1.5);
      float across=(q.x-.11*(t-.5))/width;
      float shape=max(abs(across)-1.,max(-t,t-1.));
      float thread=ruling((across+.73*t)*25.);
      return vec2(inside(shape)*(.33+.25*(1.-across*across)+.28*thread),.45+.34*across);
    }
    // Two complementary crescent cuts share a focus, leaving an open gutter.
    vec2 q=rotate2(-.27)*(p-vec2(.10,.01));
    vec2 l=q+vec2(.21,0.),r=q-vec2(.18,.025);
    float left=max(length(l)-.315,.288-length(l-vec2(.11,.035)));
    float right=max(length(r)-.362,.294-length(r+vec2(.135,.018)));
    float side=step(right,left);
    float rings=ruling(mix(length(l),length(r),side)*70.);
    return vec2(inside(min(left,right))*(.29+.19*side+.14*rings+.21*(q.y+.5)),.18+.56*side);
  }
  void main(){
    vec3 m=texture2D(plate,paper).rgb;
    m.rg=engraving(paper,m.rg);
    vec2 eye=sight.xy;
    float tilt=dot(eye,vec2(.74,-.64));
    float signedField=paper.x*.76+paper.y*.72+tilt*.96;
    float sweep=exp(-pow((signedField-.85)*3.4,2.));
    float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    float haze=.5+.5*cos(4.5*signedField+eye.x*1.2);
    vec3 stock=mix(vec3(.054,.071,.078),vec3(.127,.175,.177),haze*.7+sweep*.26);
    vec2 p=(paper-vec2(.5))*vec2(aspect,1.);
    float arc=length(p-vec2(.62,-.77))*(aspect<1.?76.:68.);
    float lines=.5+.5*cos(arc*6.28318);
    float screening=1.-smoothstep(.25,.65,fwidth(arc));
    stock+=vec3(.027,.039,.041)*pow(lines,7.)*screening*(.22+.78*sweep);
    float editionHue=aspect<1. || edition<1.5 ? edition*.026 : fract(edition*.289);
    float phase=.15+.51*paper.x-.27*paper.y+.36*m.g+eye.x*.58-eye.y*.68+editionHue;
    vec3 spectrum=.55+.42*cos(6.28318*(phase+vec3(.03,.35,.64)));
    float facet=smoothstep(.055,.84,m.r);
    vec3 silver=mix(vec3(.29,.34,.35),vec3(.95,.96,.88),facet);
    vec3 pearly=mix(silver,spectrum*(.46+.61*facet),.27+.46*sweep);
    pearly+=(.13+.26*sweep)*pow(facet,2.)*vec3(.84,.94,1.);
    vec3 color=mix(stock,pearly,smoothstep(.012,.15,m.r));
    vec2 dim=aspect<1.?vec2(640.,1024.):vec2(1024.,640.);
    vec2 px=paper*dim;
    vec2 num=(px-vec2(dim.x-(aspect<1.?88.:96.),35.))/vec2(22.,31.);
    float ink=max(m.b,max(digit(num,digits.x),digit(num-vec2(.81,0),digits.y)));
    color=mix(color,mix(vec3(.72,.77,.74),vec3(.97,.95,.88),sweep),ink);
    gl_FragColor=vec4(pow(max(vec3(0.),color+grain*.012),vec3(2.2)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function boundaries(aspect,inset=0) {
  const r=.062*Math.min(aspect,1),out=[];
  for(const [x,y,start] of [[1,-1,-.5],[1,1,0],[-1,1,.5],[-1,-1,1]]) {
    for(let k=0;k<=8;k++){
      const a=(start+k/16)*Math.PI;
      out.push([x*(.5-r/aspect)+(r-inset)*Math.cos(a)/aspect,y*(.5-r)+(r-inset)*Math.sin(a)]);
    }
  }
  return out;
}
function faceGeometry(ring,sign,z) {
  const pts=[0,0,z*sign],norm=[0,0,sign],uv=[.5,.5],ids=[];
  for(let i=0;i<ring.length;i++) {
    const [x,y]=ring[i],j=(i+1)%ring.length;
    pts.push(x,y,z*sign);norm.push(0,0,sign);uv.push(.5+x*sign,.5+y);
    ids.push(0,sign>0?i+1:j+1,sign>0?j+1:i+1);
  }
  const g=new T.BufferGeometry();g.setIndex(ids);
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));return g;
}
function edgeGeometry(inner,outer,z) {
  const pos=[],rgb=[],ids=[];
  for(const [ring,depth,tone] of [[inner,-z,.13],[outer,-z*.68,.48],[outer,-z*.41,.20],[outer,z*.46,.22],[outer,z*.68,.55],[inner,z,.18]]){
    for(const [x,y] of ring){pos.push(x,y,depth);rgb.push(tone*.87,tone,tone*.98);}
  }
  const n=inner.length;
  for(let k=0;k<5;k++)for(let i=0;i<n;i++){
    const a=k*n+i,b=k*n+(i+1)%n;ids.push(a,b,b+n,a,b+n,a+n);
  }
  const g=new T.BufferGeometry();g.setIndex(ids);g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));g.computeVertexNormals();return g;
}

export function createFoilCard({aspect=1.6,frontTexture=null,edition='01',artwork=null}={}) {
  const lease=artwork?null:obtainArtwork(aspect), art=artwork||lease.art;
  const id=Math.min(99,Math.max(0,parseInt(edition,10)||0)),z=.0095;
  const foil=new T.ShaderMaterial({vertexShader:foilVertex,fragmentShader:foilFragment,uniforms:{
    plate:{value:art.plate},numbers:{value:art.numbers},aspect:{value:aspect},edition:{value:id},digits:{value:new T.Vector2(Math.floor(id/10),id%10)}
  }});
  const front=frontTexture?new T.MeshBasicMaterial({map:frontTexture}):foil;
  const edge=new T.MeshBasicMaterial({vertexColors:true});
  const outer=boundaries(aspect),inner=boundaries(aspect,.0028*Math.min(1,aspect));
  const group=new T.Group();
  group.add(new T.Mesh(faceGeometry(inner,1,z),front),new T.Mesh(faceGeometry(inner,-1,z),foil),new T.Mesh(edgeGeometry(inner,outer,z),edge));
  group.userData.frontMaterial=front;
  group.userData.dispose=()=>{group.children.forEach(mesh=>mesh.geometry.dispose());if(front!==foil)front.dispose();foil.dispose();edge.dispose();lease?.release();};
  return group;
}
