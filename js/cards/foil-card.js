import * as T from '../glass/vendor/three.module.min.js';
import { glyphOutlines } from '../glass/glyph-cuts.js';
import { applyFaceFinish, ribbonPlateShader } from './face-finishes.js?v=soft-foil';

const TAU = Math.PI * 2;
const library = new Map();

// The two master cards use local engraving. Only the other landscape editions
// share this 3 × 2 sheet; the cover and material study can render independently.
let dieSheet = null;
function retainDies() {
  if (!dieSheet) {
    const image = new Image();
    image.src = new URL('../../assets/cards/ribbon-dies.webp', import.meta.url).href;
    const texture = new T.Texture(image);
    texture.anisotropy = 4;
    const ready = image.decode().then(() => {
      texture.needsUpdate = true;
      return true;
    }, () => false);
    dieSheet = {texture, ready, users: 0};
  }
  dieSheet.users++;
  return dieSheet;
}
function releaseDies(sheet) {
  if (--sheet.users === 0) {
    sheet.texture.dispose();
    dieSheet = null;
  }
}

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

function foldedSection(u, portrait) {
  const cu=Math.cos(u), su=Math.sin(u);
  const twist=u*.5+(portrait?.56:-.30)+.26*Math.sin(2*u);
  const angle=portrait?-1.01:-.43, c=Math.cos(angle), s=Math.sin(angle);
  return t=>{
    const radius=1+.44*t*Math.cos(twist);
    const x=radius*cu*(1+.12*Math.cos(u-.3)), y=radius*su;
    const z=.52*t*Math.sin(twist)+.52*Math.sin(2*u+.48)+.10*Math.cos(3*u)-.09*t*t;
    const yy=y*.72-z*.70, depth=z*.72+y*.70;
    return [x*c-yy*s, x*s+yy*c, depth];
  };
}

// Edition 08 folds back through a second opening. Different depths at the
// crossover keep the two branches legible, even as a small corner impression.
function crossedSection(u) {
  const su=Math.sin(u), cu=Math.cos(u), twice=Math.sin(2*u);
  const x=1.14*su, y=.61*twice, z=.32*cu;
  const dx=1.14*cu, dy=1.22*Math.cos(2*u), dz=-.32*su;
  const flat=Math.hypot(dx,dy), speed=Math.hypot(flat,dz);
  const twist=.5*u+.36+.28*Math.sin(2*u+.4);
  const wide=(.245+.06*Math.cos(u-.44))*Math.cos(twist);
  const tall=(.245+.06*Math.cos(u-.44))*Math.sin(twist);
  const bx=-dy/flat*wide-dz*dx/(flat*speed)*tall;
  const by=dx/flat*wide-dz*dy/(flat*speed)*tall;
  const bz=flat/speed*tall;
  return t=>{
    const px=x+bx*t, py=y+by*t, pz=z+bz*t;
    const yy=.95*py-.31*pz;
    return [.96*px+.28*yy, -.28*px+.96*yy, .31*py+.95*pz];
  };
}

// The relief plate stores facet height, ruling direction and silver type in RGB.
function engrave(ctx, w, h, portrait, crossed) {
  const turns = 200, bands = 46, grid = [], quads = [];
  let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
  for (let i=0; i<=turns; i++) {
    const u=TAU*i/turns;
    const section=crossed?crossedSection(u):foldedSection(u,portrait);
    const row=[];
    for (let j=0; j<=bands; j++) {
      const p=section(j/bands*2-1);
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
  return [(minX*scale+cx)/w, 1-(maxY*scale+cy)/h, (maxX-minX)*scale/w, (maxY-minY)*scale/h];
}

export function createCardArtwork({aspect=1.6,edition='01'}={}) {
  const portrait=aspect<1;
  const c=document.createElement('canvas');
  c.width=portrait?640:1024;c.height=portrait?1024:640;
  const w=c.width,h=c.height,ctx=c.getContext('2d'), margin=portrait?45:53;
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  const ribbonBounds=engrave(ctx,w,h,portrait,Number(edition)===8);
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
  return {plate,numbers,ribbonBounds,dispose(){plate.dispose();numbers.dispose();}};
}

function obtainArtwork(aspect,id) {
  const key=(aspect<1?'portrait':'landscape')+(id===8?'-08':'');
  let entry=library.get(key);
  if(!entry){entry={art:createCardArtwork({aspect,edition:id}),count:0};library.set(key,entry);}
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
  ${ribbonPlateShader}
  uniform sampler2D plate, numbers;
  uniform vec2 digits;
  uniform float aspect;
  varying vec2 paper;
  varying vec3 sight;
  float digit(vec2 uv,float id) {
    if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1)))) return 0.;
    return texture2D(numbers,vec2((id+uv.x)*.1,uv.y)).a;
  }
  void main(){
    // Fit the engraving without stretching it. Pin the corner typography to
    // the trim instead of squeezing it when a panoramic work needs a wider cut.
    float format=aspect<1. ? .625 : 1.6;
    vec2 fit=max(vec2(1.),vec2(aspect/format,format/aspect));
    vec2 artUV=(paper-.5)*fit+.5;
    vec2 corner=step(vec2(.5),paper);
    vec2 inkUV=corner+(paper-corner)*fit;
    vec3 m=texture2D(plate,inkUV).rgb;
    m.rg=ribbonPlate(artUV);
    vec2 eye=sight.xy;
    float tilt=dot(eye,vec2(.74,-.64));
    float signedField=paper.x*.76+paper.y*.72+tilt*.96;
    float sweep=ribbonSweep(paper,eye);
    float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    float haze=.5+.5*cos(4.5*signedField+eye.x*1.2);
    vec3 stock=mix(vec3(.054,.071,.078),vec3(.127,.175,.177),haze*.7+sweep*.26);
    vec2 p=(paper-vec2(.5))*vec2(aspect,1.);
    float arc=length(p-vec2(.62,-.77))*(aspect<1.?76.:68.);
    float lines=.5+.5*cos(arc*6.28318);
    float screening=1.-smoothstep(.25,.65,fwidth(arc));
    stock+=vec3(.027,.039,.041)*pow(lines,7.)*screening*(.22+.78*sweep);
    vec3 pearly=ribbonMetal(m.rg,paper,eye,aspect,sweep);
    vec3 color=mix(stock,pearly,smoothstep(.012,.15,m.r));
    vec2 dim=aspect<1.?vec2(640.,1024.):vec2(1024.,640.);
    vec2 px=inkUV*dim;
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
function edgeGeometry(inner, outer, z) {
  const positions = [], uvs = [], indices = [];
  const rings = [[inner, -1], [outer, -.74], [outer, .74], [inner, 1]];
  for (const [outline, depth] of rings) {
    for (const [x, y] of outline) {
      positions.push(x, y, z * depth);
      uvs.push(.5 + x, .5 + y);
    }
  }
  const count = inner.length;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < count; i++) {
      const a = k * count + i, b = k * count + (i + 1) % count;
      indices.push(a, b, b + count, a, b + count, a + count);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

// The stamped edge catches a warm softbox as the card turns. The tiny bevel
// facing the viewer picks up the adjoining photographic ink at reading angles.
function gildedEdge(front, z) {
  const map = front.map;
  return new T.ShaderMaterial({
    defines: map ? { PHOTO_EDGE: 1 } : {},
    uniforms: {
      photo: { value: map || null },
      crop: { value: map?.matrix || new T.Matrix3() },
      inkTint: { value: front.color || new T.Color(1, 1, 1) },
      halfDepth: { value: z }
    },
    vertexShader: `
      uniform mat3 crop;
      uniform float halfDepth;
      varying vec3 local, eye, wallNormal, capNormal;
      varying vec2 coverUV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        local = vec3(position.xy, position.z / halfDepth);
        eye = -mv.xyz;
        wallNormal = normalize(normalMatrix * normal);
        capNormal = normalize(normalMatrix * vec3(0., 0., 1.));
        coverUV = (crop * vec3(uv, 1.)).xy;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D photo;
      uniform vec3 inkTint;
      varying vec3 local, eye, wallNormal, capNormal;
      varying vec2 coverUV;
      void main() {
        vec3 view = normalize(eye);
        vec3 reflected = reflect(-view, normalize(wallNormal));
        float facing = dot(view, normalize(capNormal));
        float reveal = smoothstep(.065, .64, 1. - facing * facing);
        vec3 ink = vec3(.012, .022, .023);
        #ifdef PHOTO_EDGE
          if (facing > 0.) ink = texture2D(photo, coverUV).rgb * inkTint;
        #endif
        float light = dot(reflected, normalize(vec3(-.42, .54, .73)));
        float roll = .5 + .5 * sin(3. * light + local.z * .42 + .7);
        vec3 gold = mix(vec3(.59, .36, .13), vec3(.98, .81, .48), .16 + .71 * roll);
        float along = .84 * local.y + .55 * local.x;
        float phase = along + dot(reflected, vec3(.47, -.31, .34)) + local.z * .07;
        float flash = pow(.5 + .5 * cos(6.28318 * phase), 5.);
        vec3 spectrum = .61 + .35 * cos(6.28318 * (phase + along * .62 + vec3(.07, .40, .67)));
        gold = mix(gold, spectrum, flash * .77);
        float shoulder = smoothstep(.72, .98, abs(local.z));
        gold += vec3(.12, .094, .052) * shoulder * (.32 + .68 * roll);
        gl_FragColor = vec4(mix(ink, pow(gold, vec3(2.2)), reveal), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

// Pixel bounds of the six ruled motifs in the baked atlas. Each tuple is
// left, top, right, bottom in its 640 × 400 tile, excluding the blank stock.
const atlasBounds = [
  [179,95,512,353], [231,45,525,363], [110,105,543,351],
  [211,39,480,369], [190,67,540,357], [252,77,465,363]
];

export function createFoilCard({aspect=1.6,frontTexture=null,frontFinish=null,holoStrength=1,edition='01',artwork=null,onArtworkReady}={}) {
  const id=Math.min(99,Math.max(0,parseInt(edition,10)||0)),z=.0095;
  const lease=artwork?null:obtainArtwork(aspect,id), art=artwork||lease.art;
  const dies=aspect>=1 && id>=2 && id<=7 ? retainDies() : null;
  // Sharing the uniform objects also covers cards compiled before the atlas is ready.
  const dieUniforms={
    ribbonMap:{value:art.plate}, ribbonRect:{value:new T.Vector4(0,0,1,1)},
    ribbonInset:{value:new T.Vector2()}, edition:{value:id},
    ribbonBounds:{value:new T.Vector4(...(art.ribbonBounds || [0,0,1,1]))}
  };
  const foil=new T.ShaderMaterial({vertexShader:foilVertex,fragmentShader:foilFragment,uniforms:{
    ...dieUniforms,plate:{value:art.plate},numbers:{value:art.numbers},aspect:{value:aspect},digits:{value:new T.Vector2(Math.floor(id/10),id%10)}
  }});
  const front=frontTexture?new T.MeshBasicMaterial({map:frontTexture}):foil;
  const setFoilPointer=frontTexture && frontFinish && applyFaceFinish(front,frontFinish,aspect,dieUniforms,holoStrength);
  const edge=gildedEdge(front,z);
  const outer=boundaries(aspect),inner=boundaries(aspect,.00046*Math.min(1,aspect));
  const stockGeometry=edgeGeometry(inner,outer,z);
  const group=new T.Group();
  group.userData.stockGeometry=stockGeometry;
  group.add(new T.Mesh(faceGeometry(inner,1,z),front),new T.Mesh(faceGeometry(inner,-1,z),foil),new T.Mesh(stockGeometry,edge));
  group.userData.frontMaterial=front;
  if(setFoilPointer) group.userData.setFoilPointer=setFoilPointer;
  let disposed=false;
  if(id===8 && onArtworkReady) queueMicrotask(()=>{if(!disposed) onArtworkReady();});
  if(dies) dies.ready.then(ready=>{
    if(!ready || disposed) return;
    const tile=id-2, [left,top,right,bottom]=atlasBounds[tile];
    dieUniforms.ribbonMap.value=dies.texture;
    dieUniforms.ribbonRect.value.set((tile%3)/3,(1-Math.floor(tile/3))/2,1/3,1/2);
    dieUniforms.ribbonInset.value.set(.5/640,.5/400);
    dieUniforms.ribbonBounds.value.set(left/640,1-bottom/400,(right-left)/640,(bottom-top)/400);
    onArtworkReady?.();
  });
  group.userData.dispose=()=>{
    if(disposed) return;
    disposed=true;
    group.children.forEach(mesh=>mesh.geometry.dispose());
    if(front!==foil) front.dispose();
    foil.dispose();edge.dispose();
    if(dies) releaseDies(dies);
    lease?.release();
  };
  return group;
}
