import * as T from '../../js/glass/vendor/three.module.min.js';
import { makeInkMaterial, prepareGlazeGeometry } from '../../js/glass/ink-glaze.js';
import { letterGeometry } from '../../js/glass/orbit-letters.js';
import { glyphOutlines } from '../../js/glass/glyph-cuts.js';
import { specimenGeometry, titaniumFinish } from './titanium.js';

const stage = document.querySelector('#stage');
const canvas = stage.querySelector('canvas');
const status = document.querySelector('#status');
const lamp = document.querySelector('.light input');
const state = { form:'k', env:'paper', finish:'glaze', yaw:0, pitch:0 };
const studioColors = {
  paper: ['#c1bdb3','#eeebe3','#dedbd3'],
  dark: ['#14151a','#46434c','#232328']
};

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, antialias:true, alpha:true });
  renderer.setClearColor(0,0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.VSMShadowMap;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(28,1,.1,32);
  camera.position.z = 7;
  const rack = new T.Group();
  scene.add(rack);
  const titanium = titaniumFinish();
  titanium.material.uniforms.satin.value.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const relief=await new T.TextureLoader().loadAsync('../../js/glass/ink-relief.png');
  const glaze=makeInkMaterial(relief);
  const letters = glyphOutlines.map(({glyph,loops}) => {
    const {center,geometry}=letterGeometry(loops);
    prepareGlazeGeometry(geometry,center);
    const metal=specimenGeometry(glyph).geometry;
    const mesh=new T.Mesh(geometry,glaze);
    mesh.castShadow=true;
    rack.add(mesh);
    return {mesh,center,geometry,metal};
  });
  const hemisphere = new T.HemisphereLight(0xfff9ef,0x544b60,1.75);
  const key = new T.DirectionalLight(0xfff8f0,2.3);
  const rim = new T.DirectionalLight(0xb1a7d3,2.6);
  key.position.set(-3,5,6); rim.position.set(3,2,-2);
  scene.add(hemisphere,key,rim);

  // Only shadows land on this receiver; the photograph retains its original colours.
  const shadow = new T.Mesh(new T.PlaneGeometry(35,24),new T.ShadowMaterial({opacity:.10,depthWrite:false}));
  shadow.position.z = -.99;
  shadow.receiveShadow = true;
  scene.add(shadow);
  const softbox = new T.DirectionalLight(0xffffff,0);
  softbox.castShadow = true;
  softbox.position.set(-2,3,10);
  Object.assign(softbox.shadow.camera,{left:-5.6,right:5.6,top:3.65,bottom:-3.65,near:2,far:20});
  softbox.shadow.camera.updateProjectionMatrix();
  softbox.shadow.mapSize.set(1024,1024);
  softbox.shadow.radius=18;
  softbox.shadow.blurSamples=12;
  softbox.shadow.bias=-.001;
  scene.add(softbox);

  let photo;
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  function resize() {
    const w=stage.clientWidth,h=stage.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,2,Math.sqrt(3600000/(w*h))));
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    draw();
  }
  function draw() {
    const single = state.form==='k';
    const height = 2*camera.position.z*Math.tan(T.MathUtils.degToRad(camera.fov*.5));
    const width = height*camera.aspect;
    const scale = single ? Math.min(height*.74/1.90,width*.68/1.25)
                         : Math.min(width*.86/7.28,height*.70/2.44);
    rack.scale.setScalar(scale);
    rack.rotation.set(state.pitch,state.yaw,single?-.075:-.035,'YXZ');
    for (const [i,g] of letters.entries()) {
      g.mesh.visible=!single || i===0;
      g.mesh.position.set(single ? 0 : g.center.x,single ? 0 : g.center.y,0);
      g.mesh.geometry=state.finish==='glaze'?g.geometry:g.metal;
      g.mesh.material=state.finish==='glaze'?glaze:titanium.material;
    }
    const lightAngle = T.MathUtils.degToRad(Number(lamp.value));
    glaze.uniforms.uLampAngle.value=lightAngle;
    glaze.uniforms.uDusk.value=state.env==='dark'?1:0;
    titanium.material.uniforms.rigAngle.value = lightAngle;
    titanium.material.uniforms.dusk.value = state.env==='dark' ? 1 : 0;
    const up = scene.up;
    key.position.set(-3,5,6).applyAxisAngle(up,lightAngle);
    rim.position.set(3,2,-2).applyAxisAngle(up,lightAngle);
    softbox.position.set(-2,3,10).applyAxisAngle(up,lightAngle*.55);
    if (state.env==='mountain' && photo) {
      const ratio=photo.image.width/photo.image.height;
      photo.repeat.set(Math.min(1,camera.aspect/ratio),Math.min(1,ratio/camera.aspect));
      photo.offset.set((1-photo.repeat.x)*.53,(1-photo.repeat.y)*.5);
      scene.background=photo;
    } else {
      scene.background=null;
      const [edge,core,base]=studioColors[state.env] || studioColors.paper;
      stage.style.background='radial-gradient(ellipse at 37% 27%, '+core+', '+base+' 62%, '+edge+')';
    }
    shadow.visible=state.env!=='mountain';
    renderer.render(scene,camera);
  }
  function reset() {
    state.yaw=state.form==='k'?-.49:-.145;
    state.pitch=state.form==='k'?.15:.09;
    lamp.value='0';
    draw();
  }
  for (const group of ['form','env','finish']) {
    const buttons=[...document.querySelectorAll('[data-'+group+']')];
    for (const button of buttons) button.addEventListener('click',()=>{
      state[group]=button.dataset[group];
      for (const b of buttons) b.setAttribute('aria-pressed',String(b===button));
      if(group==='form') reset(); else draw();
    });
  }
  lamp.addEventListener('input',draw);
  document.querySelector('#reset').addEventListener('click',reset);
  let drag=null;
  function rotate(dx,dy) {
    state.yaw += dx;
    state.pitch=T.MathUtils.clamp(state.pitch+dy,-1.15,1.15);
    draw();
  }
  canvas.addEventListener('pointerdown',e=>{
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id)return;
    rotate((e.clientX-drag.x)*.007,(e.clientY-drag.y)*.006);
    drag.x=e.clientX;drag.y=e.clientY;
  });
  canvas.addEventListener('lostpointercapture',()=>{drag=null;});
  canvas.addEventListener('keydown',e=>{
    const keys={ArrowLeft:[-.07,0],ArrowRight:[.07,0],ArrowUp:[0,-.07],ArrowDown:[0,.07]};
    if(e.key==='Home'){e.preventDefault();reset();}
    else if(keys[e.key]){e.preventDefault();rotate(...keys[e.key]);}
  });
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    document.body.classList.remove('ready');
    status.textContent='三维预览已暂停，可以在下方查看同机位实拍。';
    status.hidden=false;
  });
  canvas.addEventListener('webglcontextrestored',()=>location.reload());
  reset();
  resize();
  document.body.classList.add('ready');
  status.hidden=true;
  photo=await new T.TextureLoader().loadAsync('../../assets/photos/fujim-1600.webp');
  photo.colorSpace=T.SRGBColorSpace;
  draw();
  window.addEventListener('pagehide',e=>{
    if(e.persisted)return;
    observer.disconnect();
    for(const g of letters){g.metal.dispose();g.geometry.dispose();}
    glaze.dispose();relief.dispose();titanium.dispose();photo.dispose();
    softbox.shadow.dispose();shadow.geometry.dispose();shadow.material.dispose();renderer.dispose();
  });
}
start().catch(error=>{
  status.textContent='三维预览暂时无法加载，可在下方查看实拍对照。';
  status.hidden=false;
  console.error(error);
});
