import * as T from './glass/vendor/three.module.min.js';
import { GlassRenderer } from './glass/glass.js?v=dial';
import { createFoilCard } from './cards/foil-card.js?v=plates';
import { projectCardPointer } from './cards/card-pointer.js';
import { createProgress } from './gallery-progress.js?v=dial';
import { makeLetters } from './glass/orbit-letters.js?v=dial';
import { createCardShardContact } from './glass/card-shard-contact.js?v=free-glass';
import { createShardContacts } from './glass/shard-contacts.js?v=free-glass';
import { createPaddleContacts } from './glass/paddle-contacts.js?v=free-glass';
import { createSwipeBody, kickSwipe, stepSwipe, applySwipe, resetSwipe } from './glass/swipe-motion.js?v=free-glass';

import { createGlassOrbits, poseGlassOrbits } from './glass/gallery-reeds.js?v=dial';

const { clamp, lerp, smoothstep } = T.MathUtils;
const ease = (a,b,x) => smoothstep(x,a,b);

const eye = 12;
const wallDepth = -10.2;
const height = 2*eye*Math.tan(34*Math.PI/360);
const colour = hex => new T.Color(hex);

export async function mountGallery(current,{frontFinish='gloss',onUnavailable}={}) {
  const root=document.querySelector('[data-orbit]'), stage=document.querySelector('[data-vortex]');
  const panel=root.querySelector('.orbit-scene'), title=stage.querySelector('h1'), header=document.querySelector('.site-header');
  const cards=[...root.querySelectorAll('.card')], photo=stage.querySelector('img');
  const covers=cards.map(el=>el.querySelector('img'));
  // The live shader always samples the original artwork, even during a switch
  // from a preprinted reduced-motion or context-loss poster.
  const images=covers.map(cover=>{
    if(cover.currentSrc===cover.src) return cover;
    const original=new Image();
    original.src=cover.src;
    return original;
  });
  const query=new URLSearchParams(location.search);
  const requestedK=query.get('studyK');
  const kFinish=['black','foil'].includes(requestedK) ? requestedK : 'spectrum';
  const [kStudy]=await Promise.all([
    kFinish==='black' ? null : import('./glass/k-foil.js?v=corner'),
    document.fonts.load('100px Blanquotey'),photo.decode(),...images.map(img=>img.decode())
  ]);
  if(!current()) return;

  const canvas=document.createElement('canvas');canvas.className='gallery-canvas';canvas.setAttribute('aria-hidden','true');
  const gl=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  gl.setClearColor(0,0);gl.info.autoReset=false;
  const mobile=innerWidth<700 || matchMedia('(pointer: coarse)').matches;
  const quality=mobile?'low':'medium';
  const composer=new GlassRenderer(gl,quality,false);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,1,.1,55);
  camera.position.z=eye;camera.updateMatrixWorld();
  const {letters,parts,shards,black,kInk}=makeLetters(scene,quality,kStudy?.createStudyK(kFinish));
  const liveLetters=letters.map(letter=>letter.mesh);
  const release=new Float32Array(parts.length);
  const pieceMatrices=shards.material.uniforms.uPiecePose.value;
  const contacts=createShardContacts(parts);
  const sideColor=colour(0x242424);
  const flat=new T.PlaneGeometry(1,1);
  const textures=[];
  function imageTexture(img,maxWidth) {
    // srcset density descriptors can make an HTMLImageElement's naturalWidth
    // different from its decoded bitmap size. Snapshot the actual crop into
    // an explicitly sized surface before uploading it to WebGL.
    const surface=document.createElement('canvas');
    surface.width=Math.min(maxWidth,Math.max(img.naturalWidth,img.width));
    surface.height=Math.round(surface.width*img.naturalHeight/img.naturalWidth);
    surface.getContext('2d').drawImage(img,0,0,surface.width,surface.height);
    const tex=new T.CanvasTexture(surface); tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true;tex.anisotropy=Math.min(4,gl.capabilities.getMaxAnisotropy());
    textures.push(tex);
    return tex;
  }
  function crop(tex,aspect,img,ox=.5,oy=.5) {
    const ratio=img.naturalWidth/img.naturalHeight;
    tex.repeat.set(Math.min(1,aspect/ratio),Math.min(1,ratio/aspect));
    tex.offset.set((1-tex.repeat.x)*ox,(1-tex.repeat.y)*(1-oy));
  }
  const heroPhoto=new T.Mesh(flat,new T.MeshBasicMaterial({map:imageTexture(photo,mobile?960:1600)}));
  scene.add(heroPhoto);
  const works=images.map((img,i)=>{
    const el=cards[i],aspect=Number(el.dataset.frameAspect) || 1.6;
    const frontTexture=imageTexture(img,mobile?640:1024);
    const [x,y]=getComputedStyle(covers[i]).objectPosition.split(' ').map(parseFloat);
    crop(frontTexture,aspect,img,x/100,y/100);
    const mesh=createFoilCard({aspect,frontTexture,frontFinish,holoStrength:Number(el.dataset.foilStrength ?? 1),edition:String(i+1),onArtworkReady:wake});
    scene.add(mesh);
    return {mesh,el,aspect,restMatrix:new T.Matrix4(),uv:new T.Vector2(.5,.5),printAmount:0,hover:new T.Vector3(),frontMaterial:mesh.userData.frontMaterial};
  });
  const clearCardShards=createCardShardContact(parts,works,shards);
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
  const glassOrbits=createGlassOrbits(quality,mobile);
  const activeSwipes=new Set();
  const paddle=createPaddleContacts({works,parts,shards,onHit:handleGlassHit});
  const strokeImpulse=new T.Vector3();
  let lastStrokeTime=NaN,lastStrokeScroll=0,scrollRate=0;

  // Wheel events arrive in bursts. Estimate the pace of the visible card path
  // over several frames so a single small wheel detent stays a gentle nudge.
  function measureStroke(scroll,now) {
    if(Number.isFinite(lastStrokeTime)) {
      const elapsed=Math.max(.001,(now-lastStrokeTime)/1000);
      const seconds=Math.min(.06,elapsed);
      const rate=Math.min(8,Math.abs(scroll-lastStrokeScroll)/(vh*seconds));
      scrollRate=scrollRate*Math.exp(-elapsed/.09)+rate*(1-Math.exp(-seconds/.09));
    }
    lastStrokeTime=now;lastStrokeScroll=scroll;
  }

  function handleGlassHit({kind,target,piece,velocity,lever,pose}) {
    let body;
    if(kind==='shard') {
      if(!target.swipe) {
        const radius=target.radius*target.matrix.getMaxScaleOnAxis();
        target.swipe=createSwipeBody({mass:.32+radius*.64,radius,maxTravel:mobile?1.1:1.85,maxAngle:1.9});
      }
      body=target.swipe;
    } else {
      body=kind==='offcut'?piece.offcutSwipe:piece.swipe;
    }
    const gain=lerp(.16,1,ease(.08,.83,scrollRate));
    strokeImpulse.copy(velocity).multiplyScalar(gain);
    if(kickSwipe(body,strokeImpulse,lever,pose)) activeSwipes.add(body);
  }

  function resetPaddle() {
    for(const body of activeSwipes) resetSwipe(body);
    activeSwipes.clear();
    scrollRate=0;lastStrokeTime=NaN;
    paddle.reset();contacts.reset();clearCardShards.reset();
  }
  const materials=[...glassOrbits.map(p=>p.mesh),shards];
  for(const glass of materials) glass.material.uniforms.uTraceDistance.value=16;
  const bg=colour('#faf8f3'), halo=colour('#fffaf0'), text=colour('#211e23');
  const warm=colour('#faf8f3'), middle=colour('#bdb7c1'), night=colour('#14121b'), glow=colour('#51465c');
  const darkInk=colour('#242027'),lightInk=colour('#e8e5eb');
  const V=new T.Vector3(),target=new T.Vector3(),sc=new T.Vector3(),q=new T.Quaternion(),angles=new T.Euler();
  const corners=[[-.5,.5],[.5,.5],[-.5,-.5],[.5,-.5]];
  const ctx=document.createElement('canvas').getContext('2d');

  let vw,vh,W,headerH,start,arrival,first,beat,end,photoBox,origins,disposed=false,raf=0,last=0,y=scrollY,force=true;
  let orbitTime=0,orbitRunning=false,idleTimer=0,lastSceneScroll=NaN,wasSettling=false;
  const picker=new T.Raycaster(), mouse=new T.Vector2(), hitUV=new T.Vector2(), lightUV=new T.Vector2();
  const pointerTarget=new T.Vector3(), rest=new T.Vector3();
  let pointedWork=null,pointedPrint=null,progress=null;

  // Back-facing previews have no live links. Pick their rounded footprint
  // without putting a clickable rectangle over the scene.
  function turnTowardPointer(event){
    if(event.pointerType!=='mouse' || event.buttons || y<=1 || y>end || event.target.closest?.('.site-header,#about,.site-footer')) {
      relaxTilt();return;
    }
    mouse.set(2*event.clientX/vw-1,1-2*event.clientY/vh);
    picker.setFromCamera(mouse,camera);
    // Hit-test the resting pose so the card's lift never moves its own hover target.
    const caption=event.target.closest?.('.card-text')?.closest('.card.in-reach');
    let work=null,nearest=Infinity;
    for(const candidate of works) {
      if(!candidate.mesh.visible) continue;
      const distance=projectCardPointer(picker.ray,candidate.restMatrix,candidate.aspect,hitUV);
      if(distance<nearest) {work=candidate;nearest=distance;lightUV.copy(hitUV);}
    }
    const paper=work;
    if(caption && work?.el!==caption) {
      work=works.find(candidate=>candidate.el===caption);
      lightUV.set(.5,0);
    }
    if(!work || !(work.el.classList.contains('in-reach') || work.incoming)) {
      relaxTilt();return;
    }
    pointedWork=work;
    pointedPrint=work===paper ? work : null;
    pointerTarget.set(lightUV.x*2-1,1-lightUV.y*2,1);
    wake();
  }
  function relaxTilt(){
    if(!pointedWork) return;
    pointedWork=pointedPrint=null;
    wake();
  }
  function applyCardHover(work,focus){
    const {mesh,hover}=work;
    if(!hover.z) return;
    const loose=1-focus;
    mesh.rotation.x-=hover.y*(.10+.10*loose);
    mesh.rotation.y+=hover.x*(.15+.11*loose);
    mesh.rotation.z-=hover.x*.055*loose;
    mesh.position.y+=hover.z*(.025+.066*loose);
    mesh.position.z+=hover.z*(.055+.095*loose);
  }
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
    resetPaddle();
    vw=innerWidth;vh=innerHeight;W=height*vw/vh;headerH=header.offsetHeight;
    camera.aspect=vw/vh;camera.updateProjectionMatrix();composer.setSize(vw,vh);
    start=root.getBoundingClientRect().top+scrollY;
    arrival=Math.max(vh*.52,start-vh*.35);
    first=start+vh*.63;beat=vh*(mobile?.88:1.03);
    end=first+(works.length-1+1.16)*beat+vh;
    root.style.height=(end-start)+'px';
    root.querySelector('.orbit-anchor').style.top=(first-start)+'px';
    const r=photo.getBoundingClientRect();
    photoBox={x:r.left,y:r.top+scrollY,w:r.width,h:r.height};
    const pos=getComputedStyle(photo).objectPosition.split(' ').map(parseFloat);
    crop(heroPhoto.material.map,r.width/r.height,photo,pos[0]/100,pos[1]/100);
    origins=measureWord();
    force=true;wake();
  }
  function positionPhoto(scroll){
    // Mount the cover print against the studio wall, behind both glass rails
    // and the incoming cards. Reproject its DOM rectangle at that depth.
    const r=photoBox,z=wallDepth+.5;
    heroPhoto.visible=r.y+r.h-scroll>0 && scroll>1 && r.y-scroll<vh;
    if(!heroPhoto.visible)return;
    heroPhoto.position.set(worldX(r.x+r.w/2,z),worldY(r.y+r.h/2-scroll,z),z);
    heroPhoto.scale.set(r.w/vw*W*atDepth(z),r.h/vh*height*atDepth(z),1);
  }
  const letterPhases=[0,-1.34,1.36,2.44,.09,3.59];
  const letterTiers=[0,-.15,-.215,.037,.15,.245];
  const letterHeights=[0,.15,.119,.142,.126,.13];
  function positionLetters(scroll,travel,reading,poses) {
    const kY=worldY(headerH+(vh-headerH)*.50,0);
    const R=Math.min(W*(mobile?.34:.285),height*.64);
    for(let i=0;i<letters.length;i++){
      const l=letters[i],m=poses[i],o=origins[i];
      const route=ease(.025+i*.009,1,travel);
      const angle=letterPhases[i]+travel*2.28+Math.max(0,scroll-arrival)/vh*1.20;
      const size= i===0 ? lerp(mobile?.198:.246,mobile?.148:.170,reading)*height : height*(mobile?.73:1)*letterHeights[i];
      const destScale=size/l.height;
      const z=i===0?-.16-reading*.28:Math.cos(angle)*1.17-.34;
      const dx=i===0?0:R*.82*Math.sin(angle);
      const lift=height*.012*Math.sin((scroll-arrival)/vh*.94)*route;
      const dy=i===0?kY+lift:kY+height*(letterTiers[i]+.094*Math.sin(angle+.4))+.6*lift;
      m.position.set(lerp(worldX(o.x,0),dx,route),lerp(worldY(o.y-scroll*.58,0),dy,route),z*route);
      const scale=lerp(o.height/vh*height/l.height,destScale,route);
      if(i===0) {
        const liftOff=ease(.020,.82,travel);
        m.scale.set(scale,scale,scale*lerp(.006,1,liftOff));
        m.rotation.set(liftOff*(-.19+.055*Math.sin(scroll/vh*.86)),
          liftOff*(-.64+.095*Math.sin(scroll/vh*.66)),route*(-.068+.07*reading+.031*Math.sin(scroll/vh*.87)));
      } else {
        m.scale.set(scale,scale,scale*lerp(.06,1,route));
        m.rotation.set(route*.22*Math.sin(angle+.25*i),route*.51*Math.sin(angle+.6),route*.26*Math.cos(angle+i));
      }
      m.updateMatrix();
    }
  }

  const burstDirections=[0,-.48,-1.86,3.0,.65,1.99];
  const crackOrder=[0,.08,.00,.14,.045,.19];
  const cutDelay=id=>.031*(1+Math.sin(id*2.36));
  const fullyReleased=Math.max(...parts.map(p=>crackOrder[p.letter]+.80+cutDelay(p.id)));
  function fractureTime(scroll) {
    const begin=.24*arrival;
    return (scroll-begin)/(arrival+.43*vh-begin);
  }
  function writeShardPoses(time,story,parents,matrices,release,glassness) {
    for(const p of parts) {
      const parent=parents[p.letter], i=p.id;
      const local=time-crackOrder[p.letter];
      if(local<=0){
        if(release) release[i]=0;
        if(glassness) glassness[i]=-1;
        continue;
      }
      const delay=cutDelay(i);
      const separation=ease(delay,.80+delay,local);
      if(release) release[i]=separation;
      if(glassness) glassness[i]=ease(.085+delay,.64+delay,local);
      V.copy(p.local).applyMatrix4(parent.matrix);
      const phase=orbitTime*(.099+.023*Math.sin(i*1.76));
      const a=burstDirections[p.letter]+.61*Math.sin(p.radial)+.15*p.local.y+
        .15*Math.sin(story*.75+i)+.16*story+phase;
      const depth=.30+1.12*Math.sin(i*1.91+story*.39+phase*.89);
      const rx=.375+.055*Math.sin(i*1.6), ry=.30+.065*Math.cos(i*1.9);
      target.set(worldX(vw*(.5+rx*Math.cos(a)),depth),
        worldY(headerH+(vh-headerH)*(.49-ry*Math.sin(a)),depth),depth);
      const shrink=lerp(1,(i%4===0?.99:.73)*(mobile?.8:1),separation);
      const radius=p.radius*parent.scale.x*shrink, near=depth+radius;
      target.x=clamp(target.x,worldX(10,near)+radius,worldX(vw-10,near)-radius);
      target.y=clamp(target.y,worldY(vh-16,near)+radius,worldY(headerH+12,near)-radius);
      V.lerp(target,separation);
      // Short, curved departures retain the letter's momentum before fanning out.
      const arc=Math.sin(Math.PI*separation);
      V.x+=arc*.12*Math.cos(a); V.y+=arc*.19*Math.sin(a+.75);
      angles.set(separation*(.3+1.12*Math.sin(i*1.31)+story*.085+.32*Math.sin(phase)),
        separation*(.25+1.36*Math.cos(i*.93)+.47*Math.sin(phase*.82)),separation*(.32+1.23*Math.sin(i*1.53)));
      q.setFromEuler(angles).premultiply(parent.quaternion);
      sc.copy(parent.scale).multiplyScalar(shrink);
      matrices[i].compose(V,q,sc);
    }
  }

  function readingAt(scroll) { return ease(arrival+.14*vh,first+.10*vh,scroll); }
  function storyAt(scroll) { return Math.max(0,(scroll-first)/beat+.65); }

  function positionShards(scroll,reading,dt) {
    const time=fractureTime(scroll);
    for(let i=0;i<liveLetters.length;i++) liveLetters[i].visible=i===0 || time<=crackOrder[i];
    shards.visible=time>0;
    if(!shards.visible) return;
    shards.material.uniforms.uOpacity.value=lerp(1,.82,reading);
    writeShardPoses(time,storyAt(scroll),liveLetters,pieceMatrices,release,shards.material.uniforms.uPieceGlass.value);
    for(const part of parts) {
      if(!part.swipe || !activeSwipes.has(part.swipe)) continue;
      if(shards.material.uniforms.uPieceGlass.value[part.id]>.05) applySwipe(part.swipe,part.matrix);
      else {resetSwipe(part.swipe);activeSwipes.delete(part.swipe);}
    }
    contacts.apply(release,dt);
  }

  // The proximity solver and the renderer use the same path and card dimensions.
  function writeCardPose(work,i,clock,mesh){
    const offset=clock-i, distance=Math.abs(offset);
    mesh.visible=offset> -2.2 && offset<2;
    if(!mesh.visible) return;

    const upper=i%2===0;
    const headroom=vh-headerH;
    const caption=clamp(vh*.065,46,72);
    const axis=headerH+headroom*.5;
    const portraitGap=work.aspect < 1 ? .036*vh : 0;
    const clearance=vh*(mobile ? .08 : .089)+portraitGap;
    const zoneStart=upper ? headerH+headroom*.033 : axis+clearance;
    const zoneEnd=upper ? axis-clearance : vh-Math.max(38,vh*.050);
    const aspect=work.aspect;
    const photoHeight=Math.min(zoneEnd-zoneStart-caption, vw*(mobile?.73:.38)/aspect);
    const stationY=(zoneStart+zoneEnd-caption)/2;

    // Advance along a diagonal axis while revolving in its perpendicular
    // plane. One full turn displaces the card by TWO axial steps. This gives
    // the rear, upper-right turn and the rear, lower-left turn separate places.
    let step=offset*lerp(.028,1,ease(.09,.78,distance));
    if(step<-.95) {
      // Give the approaching card a long, gently moving preview at the top
      // right. The same helix continues through this hold; only speed changes.
      const lead=-.95-step;
      step=-.95-.14*lead-.12*(1-Math.exp(-lead/.14))-2.0*Math.max(0,lead-.30)**2;
    }
    const angle=step*Math.PI;
    const sin=Math.sin(angle), cos=Math.cos(angle);
    const pitchX=-W*.39, pitchY=-height*(headroom/vh)*.42;
    const axisLength=Math.hypot(pitchX,pitchY);
    const radius=Math.min(W*.39,height*headroom/vh*.29);
    const sweep=radius*sin/axisLength;
    const z=-.22+2.32*cos;
    const frontWeight=((1+cos)*.5)**2;
    const centerY=worldY(axis,0);
    const stationX=worldX(vw*(upper?.462:.540),2.1);
    // A falling sheet slips sideways as its leading edge tips and recovers.
    // Phase belongs to scroll distance, so reversing retraces the same fall.
    const glide=ease(.15,.82,-offset);
    const fall=clamp((offset+1.24)/1.09,0,1);
    const phase=fall*7.9+.44*Math.sin(fall*4.7)+.24*Math.sin(i*1.41);
    const bank=Math.sin(phase);
    const lift=Math.sin(phase-.72);
    // Keep the outward arc visible on tall screens as the card unfolds.
    const inset=clamp((.90-vw/vh)/.45,0,1)*ease(.12,.42,-offset)*Math.max(0,-sin);
    mesh.position.set(
      pitchX*step+pitchY*sweep+stationX*frontWeight+W*(.017*glide*bank-.095*inset),
      centerY+pitchY*step-pitchX*sweep+(worldY(stationY,2.1)-centerY)*frontWeight+height*.025*glide*lift,
      z+.075*glide*bank
    );

    // Incoming backs bank into view, then open to the image. The departing
    // card turns on its other edge. Only the docked card is square to camera.
    const yaw=step<0 ? -2.52*Math.tanh(step*4.1) : -1.51*Math.tanh(step*5.4)-.16*Math.sin(Math.PI*Math.min(1,step));
    mesh.rotation.set(
      .23*sin+.085*(1-cos)+glide*(.73+.19*lift),
      yaw+.14*glide*bank,
      -.15*sin-.13*Math.tanh(step*2)+glide*(.09+.23*bank)
    );
    const width=photoHeight/vh*height*aspect*atDepth(2.1)*lerp(.77,1,(1+cos)*.5);
    mesh.scale.set(width,width/aspect,width/aspect);
    mesh.updateMatrix();
  }

  function cardPose(work,i,clock,reveal){
    const mesh=work.mesh,offset=clock-i,distance=Math.abs(offset);
    writeCardPose(work,i,clock,mesh);
    if(!mesh.visible){work.el.classList.remove('in-reach');work.el.style.opacity='0';return;}
    const focus=1-ease(.09,.64,distance);
    work.incoming=offset<0 && mesh.position.x>0;
    work.restMatrix.copy(mesh.matrix);
    applyCardHover(work,focus);
    mesh.updateMatrixWorld();
    if(mesh.userData.setFoilPointer) {
      // Sample the visible, tilted face for the print, independently of the stable hit area.
      if(work===pointedPrint) {
        picker.setFromCamera(mouse,camera);
        if(Number.isFinite(projectCardPointer(picker.ray,mesh.matrixWorld,work.aspect,hitUV))) work.uv.copy(hitUV);
        else work.uv.copy(lightUV);
      }
      mesh.userData.setFoilPointer(work.uv.x,work.uv.y,work.printAmount);
    }
    work.frontMaterial.color.setScalar(lerp(.49,1,focus));
    const facing=V.set(0,0,1).transformDirection(mesh.matrixWorld).dot(target.copy(camera.position).sub(mesh.position).normalize());
    const titleVisibility=ease(.25,.72,facing)*(1-ease(.16,.42,distance));
    work.el.classList.toggle('in-reach',titleVisibility>.015 && reveal>.88);
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const [x,yp] of corners){
      V.set(x,yp,0).applyMatrix4(mesh.matrixWorld).project(camera);
      const px=(V.x*.5+.5)*vw,py=(.5-V.y*.5)*vh;
      left=Math.min(px,left);right=Math.max(px,right);top=Math.min(py,top);bottom=Math.max(py,bottom);
    }
    const style=work.el.style;
    style.transform='translate('+left.toFixed(2)+'px,'+top.toFixed(2)+'px)';
    style.setProperty('--work-w',Math.max(1,right-left)+'px'); style.setProperty('--work-h',Math.max(1,bottom-top)+'px');
    style.setProperty('--caption',(ease(.72,1,reveal)*titleVisibility).toFixed(3));style.opacity='1';
  }

  function lighting(dark) {
    bg.copy(warm).lerp(middle,ease(.0,.48,dark)).lerp(night,ease(.31,1,dark));
    halo.copy(warm).lerp(glow,ease(.07,.94,dark));
    const luminance=bg.r*.2126+bg.g*.7152+bg.b*.0722;
    text.copy(luminance>.195 ? darkInk : lightInk);
    const b=backdrop.material.uniforms;b.base.value.copy(bg);b.halo.value.copy(halo);b.dusk.value=dark;
    const css=document.body.style;
    css.setProperty('--gallery-bg','#'+bg.getHexString());css.setProperty('--gallery-ink','#'+text.getHexString());
    css.setProperty('--gallery-header','#'+bg.getHexString()+'f1');
    css.setProperty('--gallery-rule',dark>.6?'#ffffff26':'#27232d20');
  }
  function frame(scroll,now,updateArtwork=true,dt=1/60){
    const travel=clamp(scroll/arrival,0,1);
    const raw=(scroll-first)/beat;
    const reveal=ease(first-.57*vh,first-.035*vh,scroll);
    const reading=readingAt(scroll);
    const dark=ease(start-.09*vh,first+1.48*beat,scroll);
    if(updateArtwork){
      stage.classList.toggle('k-out',scroll>1);
      panel.classList.toggle('is-off',scroll>end+2 || scroll<=1);
      lighting(dark);
    }
    if(scroll<=1 || scroll>end+2){resetPaddle();return;}
    if(updateArtwork){
      positionPhoto(scroll);
      const z=wallDepth,boundary=Math.max(0,start-scroll);
      backdrop.visible=boundary<vh;
      backdrop.scale.set(W*atDepth(z)*2.2,height*atDepth(z)*2.2,1);
      // Tuck the wall's top edge behind the cover photograph so no row is left uncovered.
      backdrop.position.set(0,worldY(boundary-(boundary>0?4:0),z)-backdrop.scale.y/2,z);
      black.color.copy(sideColor).multiplyScalar(ease(.05,.45,travel));
      kInk.uniforms.reveal.value=ease(.020,.82,travel);
      positionLetters(scroll,travel,reading,liveLetters);
      works.forEach((w,i)=>cardPose(w,i,raw,reveal));
      root.style.setProperty('--label-alpha',reveal.toFixed(3));
      progress?.update(raw,reveal);
    }
    positionShards(scroll,reading,dt);
    if(now!==undefined){
      measureStroke(scroll,now);
      paddle.begin(scroll,now);
      if(shards.visible) paddle.shards();
    }
    if(shards.visible) clearCardShards(shards.material.uniforms.uPieceGlass.value,dt);
    poseGlassOrbits(glassOrbits,raw,ease(.10,1,travel),{
      width:vw,height:vh,header:headerH,mobile,worldX,worldY,works,camera,orbitTime,dt,paddle:now===undefined?null:paddle
    });
    if(now!==undefined) paddle.end();
    composer.render(scene,camera,materials,dark,true,bg);
  }
  function tick(){
    raf=0;if(disposed||document.hidden)return;
    const now=performance.now();
    const elapsed=Math.max(0,(now-last)/1000);
    const dest=scrollY,dt=clamp(elapsed,.008,.06);last=now;
    if(force || Math.abs(y-dest)<.3)y=dest;
    else y=lerp(y,dest,1-Math.exp(-dt/.048));
    const gain=1-Math.exp(-dt/.075);
    let settling=false;
    for(const work of works) {
      if(work.mesh.userData.setFoilPointer) {
        const targetAmount=work===pointedPrint ? 1 : 0;
        work.printAmount=lerp(work.printAmount,targetAmount,gain);
        if(Math.abs(work.printAmount-targetAmount)>.001) settling=true;
        else work.printAmount=targetAmount;
      }
      const targetTilt=work===pointedWork ? pointerTarget : rest;
      work.hover.lerp(targetTilt,gain);
      if(work.hover.distanceToSquared(targetTilt)>.000004) settling=true;
      else work.hover.copy(targetTilt);
    }
    for(const body of activeSwipes) if(!stepSwipe(body,elapsed)) activeSwipes.delete(body);
    const visibleOrbit=y<=end+2 && fractureTime(y)>=fullyReleased;
    if(visibleOrbit && orbitRunning) orbitTime+=Math.min(elapsed,.12);
    if(y<=1) orbitTime=0;
    orbitRunning=visibleOrbit;
    const updateArtwork=force || lastSceneScroll!==y || settling || wasSettling;
    wasSettling=settling;lastSceneScroll=y;force=false;
    frame(y,now,updateArtwork,Math.min(.08,elapsed));
    if(y!==dest || settling || activeSwipes.size)wake();
    else if(orbitRunning){
      // Keep the glass alive at rest. Real input preempts this cheaper cadence.
      idleTimer=setTimeout(tick,Math.max(0,1000/(mobile?24:30)-(performance.now()-now)));
    }
  }
  function wake(){
    clearTimeout(idleTimer);
    if(!raf&&!disposed&&!document.hidden)raf=requestAnimationFrame(tick);
  }
  function dispose(){
    if(disposed)return;disposed=true;clearTimeout(idleTimer);resetPaddle();cancelAnimationFrame(raf);offs.forEach(f=>f());
    root.classList.remove('is-3d');panel.classList.remove('is-off');stage.classList.remove('k-out');
    document.body.classList.remove('has-gallery');canvas.remove();progress?.dispose();
    for(const el of [root,root.querySelector('.orbit-anchor'),...cards])el.removeAttribute('style');
    cards.forEach(el=>el.classList.remove('in-reach'));
    for(const key of ['--gallery-bg','--gallery-header','--gallery-rule','--gallery-ink']) document.body.style.removeProperty(key);
    materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
    letters.forEach(l=>l.mesh.geometry.dispose());black.dispose();kInk.dispose();flat.dispose();
    works.forEach(w=>w.mesh.userData.dispose());
    backdrop.material.dispose();heroPhoto.material.dispose();
    composer.dispose();gl.dispose();
  }
  try{
    panel.prepend(canvas);root.classList.add('is-3d');document.body.classList.add('has-gallery');
    // The eclipse dial replaces the old text label. A tick jumps the way keyboard focus does.
    progress=createProgress(panel,cards,index=>{
      resetPaddle();force=true;
      scrollTo({top:first+index*beat,behavior:'instant'});
    });
    measure();
    const approach=Number(query.get('approach'));
    const entryOffset=approach>=-2 && approach<0 ? approach : 0;
    function alignHash(offset=0){
      const hashId=location.hash.slice(1);
      const id=hashId==='xiaoguo-classroom'?'ai-notes':hashId;
      if(!id) return;
      resetPaddle();force=true;
      const index=id==='works'?0:cards.findIndex(card=>card.id===id);
      if(index>=0) {
        const preview=id==='works'?0:offset;
        scrollTo({top:first+(index+preview)*beat,behavior:'instant'});
      }
      else if(id==='about') document.querySelector('#about').scrollIntoView({behavior:'instant'});
    }
    alignHash(entryOffset);
    listen(window,'hashchange',()=>alignHash());
    cards.forEach((el,i)=>listen(el.querySelector('a'),'focus',()=>{
      if(Math.abs(scrollY-(first+i*beat))>.27*beat){
        resetPaddle();force=true;
        scrollTo({top:first+i*beat,behavior:'instant'});
      }
    }));
    if(matchMedia('(any-hover: hover) and (any-pointer: fine)').matches) {
      listen(document,'pointermove',turnTowardPointer,{passive:true});
      listen(document.documentElement,'pointerleave',relaxTilt);
      listen(window,'blur',relaxTilt);
    }
    listen(window,'scroll',()=>{relaxTilt();wake();},{passive:true});listen(window,'resize',measure);
    listen(document,'visibilitychange',()=>{
      if(document.hidden){
        clearTimeout(idleTimer);cancelAnimationFrame(raf);raf=0;orbitRunning=false;
        paddle.reset();lastStrokeTime=NaN;scrollRate=0;
      }else{
        last=performance.now();force=true;wake();
      }
    });
    listen(canvas,'webglcontextlost',e=>{e.preventDefault();dispose();onUnavailable?.();});
    listen(window,'pageshow',e=>{if(e.persisted)measure();});
    if(location.hash) requestAnimationFrame(()=>alignHash(entryOffset));

  }catch(error){dispose();throw error;}
  return dispose;
}
