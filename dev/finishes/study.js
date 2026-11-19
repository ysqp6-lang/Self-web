import * as T from '../../js/glass/vendor/three.module.min.js';
import { createFoilCard } from '../../js/cards/foil-card.js?v=flash';
import { createStudyK } from '../../js/glass/k-foil.js?v=roll';
import { projectCardPointer } from '../../js/cards/card-pointer.js';

const bench=document.querySelector('.bench');
const reset=document.querySelector('#reset');
const home=document.querySelector('#try-home');
const hint=document.querySelector('#hint');
const inputs=[...document.querySelectorAll('.choices input')];
const params=new URLSearchParams(location.search);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
for(const input of inputs) {
  if(params.get(input.name)===input.value) input.checked=true;
}
function selected(name) {
  return inputs.find(input=>input.name===name && input.checked).value;
}
function updateHomeLink() {
  const live=bench.classList.contains('live') && !reduced.matches;
  home.href=live ? '../../?'+new URLSearchParams({studyFace:selected('face'),studyK:selected('k')})+'#works' : '../../#works';
  home.firstChild.textContent=live ? '在首页试看 ' : '浏览作品集 ';
}
function reflectChoice() {
  history.replaceState(null,'',location.pathname+'?'+new URLSearchParams({face:selected('face'),k:selected('k')}));
  updateHomeLink();
}
if(location.protocol!=='file:') {
  home.hidden=false;
  reflectChoice();
  for(const input of inputs) input.addEventListener('change',reflectChoice);
  reduced.addEventListener('change',updateHomeLink);
}

async function mount() {
  const texture=await new T.TextureLoader().loadAsync('../../assets/works/eclipse.jpg');
  texture.colorSpace=T.SRGBColorSpace;
  let gl;
  try {
    gl=new T.WebGLRenderer({canvas:bench.querySelector('.renderer'),alpha:true,antialias:true});
  } catch(error) { texture.dispose();throw error; }
  gl.outputColorSpace=T.SRGBColorSpace;
  gl.setClearColor(0,0);gl.autoClear=false;
  const events=new AbortController(), opts={signal:events.signal};
  let raf=0,visible=true,cleaned=false,last=0,layout;
  function wake() {
    if(!raf && !cleaned && visible && !document.hidden) raf=requestAnimationFrame(draw);
  }
  const picker=new T.Raycaster(),uv=new T.Vector2();
  const views=['face','k'].map(name=>{
    const isCard=name==='face',stage=document.querySelector(isCard?'#card-stage':'#k-stage');
    const models=new Map();
    const scene=new T.Scene(),group=new T.Group(),camera=new T.PerspectiveCamera(30,1,.1,25);
    scene.add(group);
    const initial=new T.Vector2(isCard?-.095:-.10, isCard?-.225:-.52);
    const pointer=new T.Vector2(),pose=initial.clone(),goal=initial.clone();
    const v={name,stage,scene,group,camera,initial,models,pose,goal,pointer};
    if(isCard) v.light={ndc:new T.Vector2(),uv:new T.Vector2(.5,.5),active:false,amount:0};
    function trackLight(event) {
      if(!v.light) return;
      const box=stage.getBoundingClientRect();
      v.light.ndc.set(2*(event.clientX-box.left)/box.width-1,1-2*(event.clientY-box.top)/box.height);
      v.light.active=true;
    }
    // A diffuse contact shadow sits behind each specimen on the studio wall.
    const shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
      transparent:true,depthWrite:false,
      vertexShader:'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 p;void main(){vec2 q=abs(2.*p-1.)-vec2(.50,.42);float d=length(max(q,0.))+min(0.,max(q.x,q.y));gl_FragColor=vec4(.04,.05,.04,.19*(1.-smoothstep(-.27,.48,d)));}'
    }));
    scene.add(shadow);v.shadow=shadow;
    function choose() {
      const finish=selected(name);
      if(!models.has(finish)) {
        const object=isCard ? createFoilCard({aspect:1.6,edition:'01',frontTexture:texture,frontFinish:finish}) : createStudyK(finish);
        if(isCard) object.scale.set(1.6,1,1);
        else {
          const height=new T.Box3().setFromObject(object).getSize(new T.Vector3()).y;
          object.scale.multiplyScalar(1/height);
        }
        group.add(object);models.set(finish,object);
      }
      for(const [id,object] of models) object.visible=id===finish;
      wake();
    }
    for(const input of inputs.filter(input=>input.name===name)) input.addEventListener('change',choose,opts);
    choose();
    let drag=null;
    stage.tabIndex=0;
    stage.addEventListener('pointerdown',event=>{
      if(event.button!==0 || drag) return;
      stage.setPointerCapture(event.pointerId);
      drag={id:event.pointerId,x:event.clientX,y:event.clientY};
      trackLight(event);
      // Preserve the hover angle under the pointer when a drag starts.
      goal.add(pointer);pointer.set(0,0);wake();
    },opts);
    stage.addEventListener('pointermove',event=>{
      if(drag?.id===event.pointerId) {
        goal.y=T.MathUtils.clamp(goal.y+(event.clientX-drag.x)*.009,-1.4,1.4);
        goal.x=T.MathUtils.clamp(goal.x+(event.clientY-drag.y)*.008,-1.05,1.05);
        drag.x=event.clientX;drag.y=event.clientY;
      } else if(!drag && event.pointerType==='mouse' && !reduced.matches) {
        const r=stage.getBoundingClientRect();
        pointer.set(-((event.clientY-r.top)/r.height-.5)*.34,((event.clientX-r.left)/r.width-.5)*.64);
      } else return;
      trackLight(event);wake();
    },opts);
    function release(event) {
      if(drag?.id!==event.pointerId) return;
      drag=null;
      if(v.light && (event.pointerType!=='mouse' || event.type==='pointercancel' || !stage.matches(':hover'))) v.light.active=false;
      wake();
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(type,release,opts);
    stage.addEventListener('pointerleave',()=>{
      if(drag) return;
      pointer.set(0,0);if(v.light)v.light.active=false;wake();
    },opts);
    stage.addEventListener('keydown',event=>{
      pointer.set(0,0);
      if(event.key==='Home') goal.copy(initial);
      else if(event.key==='ArrowLeft')goal.y=Math.max(-1.4,goal.y-.16);
      else if(event.key==='ArrowRight')goal.y=Math.min(1.4,goal.y+.16);
      else if(event.key==='ArrowUp')goal.x=Math.max(-1.05,goal.x-.14);
      else if(event.key==='ArrowDown')goal.x=Math.min(1.05,goal.x+.14);
      else return;
      if(v.light)v.light.active=false;
      event.preventDefault();wake();
    },opts);
    return v;
  });
  function measure() {
    const b=bench.getBoundingClientRect();
    gl.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(2000000/(b.width*b.height))));
    gl.setSize(b.width,b.height,false);
    layout=views.map(v=>{
      const r=v.stage.getBoundingClientRect(),aspect=r.width/r.height,isCard=v.name==='face';
      v.camera.aspect=aspect;
      const coverage=Math.max(isCard?1.24:1.33,(isCard?1.88:1.18)/aspect);
      v.camera.position.z=coverage/(2*Math.tan(T.MathUtils.degToRad(15)))+.14;
      v.camera.updateProjectionMatrix();
      return [Math.round(r.left-b.left),Math.round(b.bottom-r.bottom),Math.round(r.width),Math.round(r.height)];
    });
    wake();
  }
  function draw(now) {
    raf=0;
    const f=reduced.matches?1:1-Math.exp(-Math.min(.06,(now-last)/1000)*19);
    last=now;let moving=false;
    gl.setScissorTest(false);gl.clear();gl.setScissorTest(true);
    views.forEach((v,i)=>{
      const x=v.goal.x+v.pointer.x,y=v.goal.y+v.pointer.y;
      v.pose.x+=(x-v.pose.x)*f;v.pose.y+=(y-v.pose.y)*f;
      if(Math.abs(x-v.pose.x)+Math.abs(y-v.pose.y)>.0003) moving=true;
      else v.pose.set(x,y);
      v.group.rotation.set(v.pose.x,v.pose.y,i===0?-.045:.018);
      const card=v.light && v.models.get('holo');
      if(card?.visible) {
        const light=v.light;
        let strength=0;
        if(light.active) {
          v.camera.updateMatrixWorld();
          card.updateWorldMatrix(true,false);
          picker.setFromCamera(light.ndc,v.camera);
          if(Number.isFinite(projectCardPointer(picker.ray,card.matrixWorld,1.6,uv))) {
            if(light.amount<.001) light.uv.copy(uv);
            light.uv.lerp(uv,f);
            strength=1;
            if(light.uv.distanceToSquared(uv)>.000002) moving=true;
          }
        }
        light.amount+=(strength-light.amount)*f;
        if(Math.abs(strength-light.amount)>.001) moving=true;
        else light.amount=strength;
        card.userData.setFoilPointer(light.uv.x,light.uv.y,light.amount);
      }
      v.shadow.scale.set((i===0?2.05:1.09)*(.50+.50*Math.abs(Math.cos(v.pose.y))),1.32,1);
      v.shadow.position.set(.065,-.079,-.43);
      v.shadow.rotation.z=v.group.rotation.z;
      gl.setScissor(...layout[i]);gl.setViewport(...layout[i]);
      gl.clearDepth();gl.render(v.scene,v.camera);
    });
    if(!bench.classList.contains('live')) {
      bench.classList.add('live');updateHomeLink();
    }
    if(moving)wake();
  }
  reset.hidden=false;
  hint.textContent='在卡面移动指针看反光。拖动或用方向键转动卡片和 K。';
  reset.addEventListener('click',()=>{
    for(const v of views){v.goal.copy(v.initial);v.pointer.set(0,0);if(v.light)v.light.active=false;}wake();
  },opts);
  const resize=new ResizeObserver(measure);resize.observe(bench);
  const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;if(visible)wake();else{cancelAnimationFrame(raf);raf=0;}});observer.observe(bench);
  measure();document.addEventListener('visibilitychange',wake,opts);
  function dispose() {
    if(cleaned) return;
    cleaned=true;events.abort();resize.disconnect();observer.disconnect();cancelAnimationFrame(raf);
    for(const v of views){
      v.stage.removeAttribute('tabindex');v.shadow.geometry.dispose();v.shadow.material.dispose();
      for(const object of v.models.values()) object.userData.dispose();
    }
    texture.dispose();gl.dispose();bench.classList.remove('live');updateHomeLink();
    reset.hidden=true;hint.textContent='选择材质，比较同角度实拍。';
  }
  gl.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();dispose();},opts);
  window.addEventListener('pagehide',e=>{if(!e.persisted)dispose();},opts);
}
mount().catch(()=>{hint.textContent='选择材质，比较同角度实拍。';});
