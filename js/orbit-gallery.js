import * as T from './glass/vendor/three.module.min.js';
import { ArtGlass, GlassRenderer } from './glass/glass.js';
import { makeLetters } from './glass/orbit-letters.js';

const { clamp, lerp, smoothstep } = T.MathUtils;
const ease = (a,b,x) => smoothstep(x,a,b);
const tau = Math.PI*2;
const eye = 12;
const height = 2*eye*Math.tan(34*Math.PI/360);
const colour = hex => new T.Color(hex);

export async function mountGallery(current) {
  const root=document.querySelector('[data-orbit]'), stage=document.querySelector('[data-vortex]');
  const panel=root.querySelector('.orbit-scene'), title=stage.querySelector('h1'), header=document.querySelector('.site-header');
  const cards=[...root.querySelectorAll('.card')], photo=stage.querySelector('img');
  const images=cards.map(el=>el.querySelector('img'));
  await Promise.all([document.fonts.load('100px Blanquotey'),photo.decode(),...images.map(img=>img.decode())]);
  if(!current()) return;

  const canvas=document.createElement('canvas');canvas.className='gallery-canvas';canvas.setAttribute('aria-hidden','true');
  const gl=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  gl.setClearColor(0,0);gl.info.autoReset=false;
  const mobile=innerWidth<700 || matchMedia('(pointer: coarse)').matches;
  const quality=mobile?'low':'medium';
  const composer=new GlassRenderer(gl,quality,false);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,1,.1,55);
  camera.position.z=eye;camera.updateMatrixWorld();
  const {letters,parts,shards,face,edge}=makeLetters(scene,quality);
  scene.add(new T.HemisphereLight(0xfff9ef,0x544b60,1.75));
  const key=new T.DirectionalLight(0xfff8f0,2.3);key.position.set(-3,5,6);scene.add(key);
  const rim=new T.DirectionalLight(0xb1a7d3,2.6);rim.position.set(3,2,-2);scene.add(rim);
  const flat=new T.PlaneGeometry(1,1);
  const textures=[];
  function imagePlane(img) {
    // srcset density descriptors can make an HTMLImageElement's naturalWidth
    // different from its decoded bitmap size. Snapshot the actual crop into
    // an explicitly sized surface before uploading it to WebGL.
    const surface=document.createElement('canvas');
    surface.width=Math.min(mobile?960:1600,Math.max(img.naturalWidth,img.width));
    surface.height=Math.round(surface.width*img.naturalHeight/img.naturalWidth);
    surface.getContext('2d').drawImage(img,0,0,surface.width,surface.height);
    const tex=new T.CanvasTexture(surface); tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true;tex.anisotropy=Math.min(4,gl.capabilities.getMaxAnisotropy());
    textures.push(tex);
    const mat=new T.MeshBasicMaterial({map:tex,side:T.DoubleSide});
    const mesh=new T.Mesh(flat,mat);scene.add(mesh);return mesh;
  }
  function crop(tex,aspect,img,ox=.5,oy=.5) {
    const ratio=img.naturalWidth/img.naturalHeight;
    tex.repeat.set(Math.min(1,aspect/ratio),Math.min(1,ratio/aspect));
    tex.offset.set((1-tex.repeat.x)*ox,(1-tex.repeat.y)*(1-oy));
  }
  const heroPhoto=imagePlane(photo);
  const works=images.map((img,i)=>({ mesh:imagePlane(img),el:cards[i],img }));
  const backdrop=new T.Mesh(flat,new T.ShaderMaterial({
    uniforms:{base:{value:colour('#faf8f3')},halo:{value:colour('#fffaf0')},dusk:{value:0}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 vUv;uniform vec3 base,halo;uniform float dusk;
      void main(){
        vec2 delta=(vUv-vec2(.60,.59))*vec2(2.8,2.1);
        float light=exp(-4.*dot(delta,delta));
        float horizon=exp(-12.*abs(vUv.y-.47+vUv.x*.07));
        gl_FragColor=vec4(mix(base,halo,light*.79+horizon*dusk*.15),1.);
      }`
  }));scene.add(backdrop);
  const pane=new ArtGlass({type:'hybrid',quality,width:1.80,height:2.52,thickness:.15,fluteDensity:19,fluteDepth:.010,waveAmplitude:.14,waveFrequency:1.18,roughness:.038,refractionStrength:.53});
  const lens=new ArtGlass({type:'optical',quality,width:1.55,height:1.12,thickness:.24,bevel:.13,refractionStrength:.84,edgeColor:'#b1adb9'});
  const wave=new ArtGlass({type:'wave',quality,width:1.64,height:2.12,thickness:.16,waveAmplitude:.125,waveFrequency:1.18,roughness:.10,refractionStrength:.7});

  const materials=[pane,lens,wave,shards];
  for(const glass of materials) glass.material.uniforms.uTraceDistance.value=8.5;
  const bg=colour('#faf8f3'), halo=colour('#fffaf0'), text=colour('#211e23');
  const warm=colour('#faf8f3'), middle=colour('#bdb7c1'), night=colour('#14121b'), glow=colour('#51465c');
  const darkInk=colour('#242027'),lightInk=colour('#e8e5eb');
  const rock=colour('#17161b'), silver=colour('#797282'), graphite=colour('#39333f'), purple=colour('#63566e');
  const V=new T.Vector3(),target=new T.Vector3(),sc=new T.Vector3(),q=new T.Quaternion(),angles=new T.Euler();
  const corners=[[-.5,.5],[.5,.5],[-.5,-.5],[.5,-.5]];
  const ctx=document.createElement('canvas').getContext('2d');

  let vw,vh,W,headerH,start,arrival,first,beat,end,photoBox,origins,disposed=false,raf=0,last=0,y=scrollY,force=true;
  const offs=[];
  function listen(obj,type,fn,opts){obj.addEventListener(type,fn,opts);offs.push(()=>obj.removeEventListener(type,fn,opts));}
  const atDepth=z=>(eye-z)/eye;
  const worldX=(x,z)=>(x/vw-.5)*W*atDepth(z);
  const worldY=(py,z)=>(.5-py/vh)*height*atDepth(z);

  // Use the actual font baseline and DOM ranges, including kerning on either
  // side of the separate K span. The fallback heading remains the accessible name.
  function measureWord() {
    const css=getComputedStyle(title), size=parseFloat(css.fontSize);
    ctx.font=css.fontWeight+' '+size+'px '+css.fontFamily;
    const full=ctx.measureText('Kysoul');
    const ascent=full.fontBoundingBoxAscent || size*.8, descent=full.fontBoundingBoxDescent || size*.2;
    const top=title.getBoundingClientRect().top+scrollY-(parseFloat(title.style.getPropertyValue('--py'))||0)+parseFloat(css.paddingTop);
    const baseline=top+(parseFloat(css.lineHeight)-ascent-descent)/2+ascent;
    const walker=document.createTreeWalker(title,NodeFilter.SHOW_TEXT), result=[];
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      for(let i=0;i<node.length;i++){
        const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+1);
        const metrics=ctx.measureText(node.data[i]);
        result.push({x:range.getBoundingClientRect().left+(metrics.actualBoundingBoxRight-metrics.actualBoundingBoxLeft)/2,
          y:baseline+(metrics.actualBoundingBoxDescent-metrics.actualBoundingBoxAscent)/2,
          height:metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent});
      }
    }
    return result;
  }
  function measure(){
    vw=innerWidth;vh=innerHeight;W=height*vw/vh;headerH=header.offsetHeight;
    camera.aspect=vw/vh;camera.updateProjectionMatrix();composer.setSize(vw,vh);
    start=root.getBoundingClientRect().top+scrollY;
    arrival=Math.max(vh*.52,start-vh*.35);
    first=start+vh*.63;beat=vh*(mobile?.88:1.03);
    end=first+3.63*beat+vh;
    root.style.height=(end-start)+'px';
    root.querySelector('.orbit-anchor').style.top=(first-start)+'px';
    const r=photo.getBoundingClientRect();
    photoBox={x:r.left,y:r.top+scrollY,w:r.width,h:r.height};
    const pos=getComputedStyle(photo).objectPosition.split(' ').map(parseFloat);
    crop(heroPhoto.material.map,r.width/r.height,photo,pos[0]/100,pos[1]/100);
    origins=measureWord();force=true;wake();
  }
  function positionPhoto(scroll){
    const r=photoBox,z=-2.2;
    heroPhoto.visible=r.y+r.h-scroll>0 && scroll>1 && r.y-scroll<vh;
    if(!heroPhoto.visible)return;
    heroPhoto.position.set(worldX(r.x+r.w/2,z),worldY(r.y+r.h/2-scroll,z),z);
    heroPhoto.scale.set(r.w/vw*W*atDepth(z),r.h/vh*height*atDepth(z),1);
  }
  function positionLetters(scroll,travel,reading) {
    const kY=worldY(headerH+(vh-headerH)*.50,0);
    const R=Math.min(W*(mobile?.34:.285),height*.64);
    const positions=[0,-1.34,1.36,2.44,.09,3.59];
    const tiers=[0,-.15,-.215,.037,.15,.245];
    for(let i=0;i<letters.length;i++){
      const l=letters[i],m=l.mesh,o=origins[i];
      const route=ease(.025+i*.009,1,travel);
      const angle=positions[i]+travel*2.28+Math.max(0,scroll-arrival)/vh*1.20;
      const size= i===0 ? lerp(mobile?.18:.222,mobile?.122:.151,reading)*height : height*(mobile?.73:1)*([0,.15,.119,.142,.126,.13][i]);
      const destScale=size/l.height;
      const z=i===0?-.16-reading*.95:Math.cos(angle)*1.17-.34;
      const dx=i===0?-(mobile?.34:.31)*W*reading:R*.82*Math.sin(angle);
      const dy=i===0?kY+height*.119*reading:kY+height*(tiers[i]+.075*Math.sin(angle+.4));
      m.position.set(lerp(worldX(o.x,0),dx,route),lerp(worldY(o.y-scroll*.58,0),dy,route),z*route);
      const scale=lerp(o.height/vh*height/l.height,destScale,route);
      m.scale.set(scale,scale,scale*lerp(.06,1,route));
      m.rotation.set(route*(i===0?-.105:.22*Math.sin(angle+.25*i)),route*(i===0?-.31+.18*Math.sin(scroll/vh*.66):.51*Math.sin(angle+.6)),
        route*(i===0?-.068+.07*reading:.26*Math.cos(angle+i)));
      m.updateMatrixWorld();m.visible=scroll>1;
    }
  }

  const burstDirections=[0,-.48,-1.86,3.0,.65,1.99];
  function positionShards(burst,story,reading){
    shards.visible=burst>0;
    if(!shards.visible)return;
    const u=shards.material.uniforms;
    u.uVitrify.value=ease(.015,.41,burst);u.uInk.value.copy(face.color);
    u.uOpacity.value=lerp(1,.79,reading);
    letters.slice(1).forEach(l=>{l.mesh.visible=false;});
    // A shared viewport-space ellipse keeps even the nearest pieces inside the
    // frame. Their individual depth still drives foreshortening and occlusion.
    for(const p of parts){
      const parent=letters[p.letter].mesh, i=p.id;
      V.copy(p.local).applyMatrix4(parent.matrixWorld);
      const a=burstDirections[p.letter]+.62*Math.sin(p.radial)+.16*p.local.y+.075*Math.sin(story*.71+i);
      const depth=.42+1.32*Math.sin(i*1.91+story*.24);
      const rx=.36+.070*Math.sin(i*1.6), ry=.279+.081*Math.cos(i*1.9);
      target.set(worldX(vw*(.5+rx*Math.cos(a)),depth),worldY(headerH+(vh-headerH)*(.49-ry*Math.sin(a)),depth),depth);
      const scale=parent.scale.x*lerp(1,(i%4===0?.99:.73)*(mobile?.8:1),burst);
      const radius=p.radius*scale, near=depth+radius;
      const left=worldX(10,near)+radius, right=worldX(vw-10,near)-radius;
      target.x=clamp(target.x,left,right);
      target.y=clamp(target.y,worldY(vh-16,near)+radius,worldY(headerH+12,near)-radius);
      V.lerp(target,burst);
      angles.set(burst*(.3+1.12*Math.sin(i*1.31))+story*.07*burst,
        burst*(.25+1.36*Math.cos(i*.93)),burst*(.32+1.23*Math.sin(i*1.53)));
      q.setFromEuler(angles).premultiply(parent.quaternion);
      sc.setScalar(scale);p.matrix.compose(V,q,sc);
    }
  }

  function cardPose(work,i,clock,reveal){
    const d=i-clock,ad=Math.abs(d),mesh=work.mesh;
    const focus=1-ease(.07,.93,ad);
    mesh.visible=reveal>.002 && ad<1.5;
    work.el.classList.toggle('in-reach',mesh.visible && ad<.48 && reveal>.76);
    if(!mesh.visible){work.el.style.opacity='0';return;}
    const radius=Math.min(W*.295,height*.69),a=d*1.72;
    const z=.92+Math.cos(a)*1.20-ad*.95;
    mesh.position.set(radius*Math.sin(a)-W*(.025*focus+.085*ease(.56,1,Math.max(0,-d))), .16+height*(.227*d+.061*Math.sin(a))+(1-reveal)*(-height*.55),z);
    mesh.rotation.set(.08*Math.sin(a),-.73*Math.sin(a),.106*Math.sin(a));
    const width=Math.min(W*(mobile?.73:.49),height*.92)*atDepth(z)*lerp(.36,1,focus)*reveal*(1-ease(1.01,1.5,ad));
    const aspect=i===3?2.03:1.60;
    mesh.scale.set(width,width/aspect,1);mesh.updateMatrixWorld();
    const light=lerp(.41,1,focus);
    mesh.material.color.setRGB(light,light,light);
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const [x,yp] of corners){
      V.set(x,yp,0).applyMatrix4(mesh.matrixWorld).project(camera);
      const px=(V.x*.5+.5)*vw,py=(.5-V.y*.5)*vh;
      left=Math.min(px,left);right=Math.max(px,right);top=Math.min(py,top);bottom=Math.max(py,bottom);
    }
    const style=work.el.style;
    style.transform='translate('+left.toFixed(2)+'px,'+top.toFixed(2)+'px)';
    style.setProperty('--work-w',Math.max(1,right-left)+'px'); style.setProperty('--work-h',Math.max(1,bottom-top)+'px');
    style.setProperty('--caption',(ease(.72,1,reveal)*(1-ease(.15,.56,ad))).toFixed(3));style.opacity='1';
  }

  function lighting(dark) {
    bg.copy(warm).lerp(middle,ease(.0,.48,dark)).lerp(night,ease(.31,1,dark));
    halo.copy(warm).lerp(glow,ease(.07,.94,dark));
    const luminance=bg.r*.2126+bg.g*.7152+bg.b*.0722;
    text.copy(luminance>.195 ? darkInk : lightInk);
    face.color.copy(rock).lerp(silver,dark);edge.color.copy(graphite).lerp(purple,dark);
    edge.emissive.copy(purple).multiplyScalar(.16*dark);face.roughness=.53;
    const b=backdrop.material.uniforms;b.base.value.copy(bg);b.halo.value.copy(halo);b.dusk.value=dark;
    const css=document.body.style;
    css.setProperty('--gallery-bg','#'+bg.getHexString());css.setProperty('--gallery-ink','#'+text.getHexString());
    css.setProperty('--gallery-header','#'+bg.getHexString()+'f1');
    css.setProperty('--gallery-rule',dark>.6?'#ffffff26':'#27232d20');
  }
  function frame(scroll){
    const travel=clamp(scroll/arrival,0,1);
    const burst=ease(arrival+.04*vh,first-.12*vh,scroll);
    const raw=(scroll-first)/beat,section=Math.floor(raw);
    // Plateaus lock the picture, while letters, glass and lighting use unsnapped scroll.
    const clock=section+ease(.18,.84,raw-section);
    const reveal=ease(first-.57*vh,first-.035*vh,scroll);
    const reading=ease(arrival+.14*vh,first+.10*vh,scroll);
    const dark=ease(start-.09*vh,first+1.48*beat,scroll);
    stage.classList.toggle('k-out',scroll>1);
    panel.classList.toggle('is-off',scroll>end+2 || scroll<=1);
    lighting(dark);
    if(scroll<=1 || scroll>end+2)return;
    positionPhoto(scroll);
    // Put the studio wall exactly below the original cover caption as it scrolls up.
    const z=-3.8, boundary=Math.max(0,start-scroll);
    backdrop.visible=boundary<vh;
    backdrop.scale.set(W*atDepth(z)*2.2,height*atDepth(z)*2.2,1);
    backdrop.position.set(0,worldY(boundary,z)-backdrop.scale.y/2,z);
    positionLetters(scroll,travel,reading);
    const story=Math.max(0,raw+.65);
    positionShards(burst,story,reading);
    works.forEach((w,i)=>cardPose(w,i,clock,reveal));
    const drift=(scroll-first)/vh;
    const glassIn=ease(.17,.80,travel);
    pane.visible=glassIn>.002;
    pane.position.set(W*(-.255+.115*Math.sin(drift*1.57+.35)),height*(.077+.112*Math.sin(drift*.98)),1.27+1.3*Math.cos(drift*.91));
    pane.rotation.set(.13+.18*Math.sin(drift*.81),-.34+.33*Math.sin(drift*.95),-.21+.16*Math.sin(drift*1.19));
    const narrow=mobile?.55:1;
    pane.scale.setScalar(narrow*lerp(.66,1,glassIn));pane.material.uniforms.uOpacity.value=glassIn*lerp(.86,.65,reading);
    lens.visible=glassIn>.15;
    lens.position.set(W*(.271+.056*Math.sin(drift*1.25)),height*(.14+.073*Math.cos(drift)),.85-1.3*Math.sin(drift*.92));
    lens.rotation.set(-.22,.39+drift*.18,.22+drift*.13);lens.scale.setScalar(narrow*lerp(.55,1,glassIn));
    lens.material.uniforms.uOpacity.value=glassIn*.87;
    wave.visible=!mobile && burst>.06;
    wave.position.set(W*(.20+.089*Math.sin(drift*1.38)),height*(-.155+.115*Math.sin(drift*1.12)),1.55+1.32*Math.sin(drift*1.33));
    wave.rotation.set(.26,-.43+.36*Math.sin(drift*1.06),.24-.15*Math.cos(drift));
    wave.scale.setScalar(.82);wave.material.uniforms.uOpacity.value=burst*.70;
    root.style.setProperty('--label-alpha',reveal.toFixed(3));
    composer.render(scene,camera,materials,dark,true,bg);
  }
  function tick(now){
    raf=0;if(disposed||document.hidden)return;
    const dest=scrollY,dt=Math.min(.06,Math.max(.008,(now-last)/1000));last=now;
    if(force || Math.abs(y-dest)<.3)y=dest;
    else y=lerp(y,dest,1-Math.exp(-dt/.048));
    force=false;frame(y);
    if(y!==dest)wake();
  }
  function wake(){if(!raf&&!disposed&&!document.hidden)raf=requestAnimationFrame(tick);}
  function dispose(){
    if(disposed)return;disposed=true;cancelAnimationFrame(raf);offs.forEach(f=>f());
    root.classList.remove('is-3d');panel.classList.remove('is-off');stage.classList.remove('k-out');
    document.body.classList.remove('has-gallery');canvas.remove();
    for(const el of [root,root.querySelector('.orbit-anchor'),...cards])el.removeAttribute('style');
    cards.forEach(el=>el.classList.remove('in-reach'));
    for(const key of ['--gallery-bg','--gallery-header','--gallery-rule','--gallery-ink']) document.body.style.removeProperty(key);
    materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
    letters.forEach(l=>l.mesh.geometry.dispose());face.dispose();edge.dispose();flat.dispose();
    [backdrop,heroPhoto,...works.map(w=>w.mesh)].forEach(m=>m.material.dispose());
    composer.dispose();gl.dispose();
  }
  try{
    panel.prepend(canvas);root.classList.add('is-3d');document.body.classList.add('has-gallery');
    works.forEach((w,i)=>crop(w.mesh.material.map,i===3?2.03:1.6,w.img));
    measure();
    function alignHash(){if(location.hash==='#works')scrollTo({top:first,behavior:'instant'});if(location.hash==='#about')document.querySelector('#about').scrollIntoView({behavior:'instant'});}
    alignHash();
    cards.forEach((el,i)=>listen(el.querySelector('a'),'focus',()=>{
      if(Math.abs(scrollY-(first+i*beat))>.27*beat)scrollTo({top:first+i*beat,behavior:'instant'});
    }));
    listen(window,'scroll',wake,{passive:true});listen(window,'resize',measure);
    listen(document,'visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;}else{force=true;wake();}});
    listen(canvas,'webglcontextlost',e=>{e.preventDefault();dispose();});
    listen(window,'pageshow',e=>{if(e.persisted)measure();});
    if(location.hash==='#works' || location.hash==='#about')requestAnimationFrame(alignHash);

  }catch(error){dispose();throw error;}
  return dispose;
}
