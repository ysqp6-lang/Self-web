import * as T from '../../js/glass/vendor/three.module.min.js';
import {createFoilCard} from '../../js/cards/foil-card.js?v=gilded-paper';

const sheet=document.querySelector('.sheet'),canvas=sheet.querySelector('canvas');
const reset=document.querySelector('#reset'), hint=document.querySelector('#instructions');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let renderer;
function fallback() {
  sheet.classList.remove('ready');sheet.classList.add('unavailable');
  reset.hidden=true;hint.textContent='浏览器实拍 · 横版与竖版';
}
try { renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power'}); }
catch {fallback();}
if(renderer) mount(renderer);

function mount(gl) {
  sheet.classList.remove('unavailable');reset.hidden=false;
  hint.textContent='拖动卡片翻转，观察刻纹里的光谱。';
  gl.outputColorSpace=T.SRGBColorSpace;gl.setClearColor(0,0);gl.setScissorTest(true);
  const views=[],events=new AbortController(),options={signal:events.signal};
  let raf=0,lastTime=0,visible=true,layout=null;
  const shadowMaterial=()=>new T.ShaderMaterial({transparent:true,depthWrite:false,
    uniforms:{alpha:{value:.22}},
    vertexShader:'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 p;uniform float alpha;
      void main(){vec2 q=abs(p*2.-1.)-vec2(.50,.46);float d=length(max(q,0.))+min(0.,max(q.x,q.y));
        float a=(1.-smoothstep(-.18,.48,d))*alpha;
        gl_FragColor=vec4(.021,.026,.020,a);
        #include <colorspace_fragment>
      }`
  });
  for(const [i,handle] of [...document.querySelectorAll('.handle')].entries()){
    const aspect=i?5/8:8/5, width=i?1.70:2.90,height=width/aspect;
    const scene=new T.Scene(), camera=new T.PerspectiveCamera(32,1,.1,30);
    const card=createFoilCard({aspect,edition:i?'02':'01'});
    card.scale.set(width,height,Math.min(width,height)*1.32);scene.add(card);
    const shadow=new T.Mesh(new T.PlaneGeometry(1,1),shadowMaterial());scene.add(shadow);
    const start=new T.Vector3(i?.17:-.19,i?Math.PI+.38:Math.PI-.27,i?.078:-.103);
    const view={handle,scene,camera,card,shadow,width,height,start,target:start.clone(),pose:start.clone(),hover:new T.Vector2(),drag:null};
    views.push(view);
    function restore(){view.target.copy(start);view.hover.set(0,0);wake();}
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0 || view.drag) return;
      handle.setPointerCapture(e.pointerId);view.drag={id:e.pointerId,x:e.clientX,y:e.clientY};
      view.hover.set(0,0);wake();
    },options);
    handle.addEventListener('pointermove',e=>{
      if(view.drag) {
        if(view.drag.id!==e.pointerId)return;
        view.target.y+=(e.clientX-view.drag.x)*.010;
        view.target.x+=(e.clientY-view.drag.y)*.010;
        view.drag.x=e.clientX;view.drag.y=e.clientY;
      } else if(e.pointerType==='mouse' && !reduced.matches) {
        const r=handle.getBoundingClientRect();view.hover.set((e.clientX-r.left)/r.width-.5,(e.clientY-r.top)/r.height-.5);
      } else return;
      wake();
    },options);
    function drop(e){if(view.drag?.id===e.pointerId)view.drag=null;view.hover.set(0,0);wake();}
    for(const event of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(event,drop,options);
    handle.addEventListener('pointerleave',()=>{view.hover.set(0,0);wake();},options);
    handle.addEventListener('dblclick',restore,options);
    handle.addEventListener('keydown',e=>{
      if(e.key==='Home')restore();
      else if(e.key==='ArrowLeft')view.target.y-=.32;
      else if(e.key==='ArrowRight')view.target.y+=.32;
      else if(e.key==='ArrowUp')view.target.x-=.27;
      else if(e.key==='ArrowDown')view.target.x+=.27;
      else return;
      e.preventDefault();wake();
    },options);
  }
  function wake(){if(!raf && visible && !document.hidden)raf=requestAnimationFrame(frame);}
  function measure(){
    const area=sheet.getBoundingClientRect();gl.setPixelRatio(Math.min(devicePixelRatio,1.65,Math.sqrt(1800000/(area.width*area.height))));gl.setSize(area.width,area.height,false);
    layout=views.map(v=>{
      const r=v.handle.getBoundingClientRect(),a=r.width/r.height;
      const cam=v.camera;
      cam.aspect=a;cam.position.z=Math.max(v.height*1.24,v.width/a*1.17,v.width*.92)/(2*Math.tan(T.MathUtils.degToRad(16)))+.26;
      cam.updateProjectionMatrix();
      return [Math.round(r.left-area.left),Math.round(area.bottom-r.bottom),Math.round(r.width),Math.round(r.height)];
    });
    wake();
  }
  function frame(time){
    raf=0;const dt=Math.min(.055,(time-lastTime)/1000||.016);lastTime=time;
    const factor=reduced.matches?1:1-Math.exp(-dt*17);
    let turning=false;
    for(const [i,v] of views.entries()){
      const x=v.target.x+v.hover.y*.3,y=v.target.y+v.hover.x*.34;
      v.pose.x+=(x-v.pose.x)*factor;v.pose.y+=(y-v.pose.y)*factor;v.pose.z=v.target.z;
      if(Math.abs(x-v.pose.x)+Math.abs(y-v.pose.y)>.0005)turning=true;
      else {v.pose.x=x;v.pose.y=y;}
      v.card.rotation.set(v.pose.x,v.pose.y,v.pose.z);
      const shadowWidth=v.width*(.18+.82*Math.abs(Math.cos(v.pose.y)));
      const shadowHeight=v.height*(.26+.74*Math.abs(Math.cos(v.pose.x)));
      v.shadow.scale.set(1.49*shadowWidth,1.47*shadowHeight,1);
      v.shadow.position.set(.11,-.19,-.55);v.shadow.rotation.z=v.pose.z;
      v.shadow.material.uniforms.alpha.value=.30-.07*Math.abs(Math.sin(v.pose.y));
      gl.setViewport(...layout[i]);gl.setScissor(...layout[i]);gl.render(v.scene,v.camera);
    }
    sheet.classList.add('ready');if(turning)wake();
  }
  reset.addEventListener('click',()=>{for(const v of views){v.target.copy(v.start);v.hover.set(0,0);}wake();},options);
  const resize=new ResizeObserver(measure);resize.observe(sheet);
  const intersection=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)wake();else{cancelAnimationFrame(raf);raf=0;}});intersection.observe(sheet);
  document.addEventListener('visibilitychange',wake,options);measure();
  function dispose(){
    events.abort();resize.disconnect();intersection.disconnect();cancelAnimationFrame(raf);
    for(const v of views){v.card.userData.dispose();v.shadow.geometry.dispose();v.shadow.material.dispose();}
    gl.dispose();
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();dispose();fallback();},options);
  window.addEventListener('pagehide',e=>{if(!e.persisted)dispose();},options);
}
