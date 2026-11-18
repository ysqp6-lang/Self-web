import * as THREE from '../../js/glass/vendor/three.module.min.js';
import { ArtGlass, GlassRenderer, QUALITY } from '../../js/glass/glass.js';

import { LetterFracture } from './fracture.js?v=gallery1';

const $ = s => document.querySelector(s);
const canvas = $('#scene'), viewport = $('#viewport');
const url = new URL(location.href);
const state = {
  study: url.searchParams.get('study') || 'assembly', dark: url.searchParams.get('theme') === 'dark',
  view: url.searchParams.get('view') || 'front', moving: false, compare: false,
  quality: innerWidth < 700 || matchMedia('(pointer: coarse)').matches ? 'low' : 'medium',
  strength: 1, form: 1, density: 24, frequency: 2.1, thickness: 1, ior: 1.5, roughness: .035,
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let renderer, composer, disposed = false, raf = 0, movingTime = 0, lastTime = 0, dragging = null;
let resizeObserver, intersectionObserver, onScreen = true, contextLost = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, .1, 60);
const orbit = { yaw: 0, pitch: 0, distance: 12.5 };
const glasses = [], assets = new Set();
let fracture, playing = false;
let progress = THREE.MathUtils.clamp(Number(url.searchParams.get('progress')) || 0,0,1);
let photo, typePlane, testPlane, knot, floor, lines, light, backdrop;
let lastFrameMs = 0, frameCount = 0;
const shaderErrors = [];

const descriptions = {
  fluted: '连续竖向曲面把图像切成柔软的透镜。拖动视角，观察条纹与高光的变化。',
  wave: '非对称波浪让文字和图像连续弯折，轮廓也随曲面起伏。',
  optical: '斜切透镜从一端向另一端增厚，中央微凸，边缘有八个窄切面。转动时观察山脊在切面交界处的错位。',
  hybrid: '细棱沿着大波面弯曲。拖动视角，观察同一行字如何先弯折，再分成细束。',
  fracture: 'K 留在原位，其余五个字母先拉开字距，再沿笔画的斜切口裂成玻璃。',
  hammered: '大小不一的浅凹面分散折射山脊、字母和陶瓷结。拖动视角可检查凹面的深度。',
  assembly: '不同深度、不同曲面。三片玻璃在同一空间里相遇。',
};

function textureFromCanvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function plane(w, h, texture) {
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material); scene.add(m); return m;
}

function updateContent() {
  const bg = state.dark ? '#16131f' : '#eae7de';
  const ink = state.dark ? '#e7e2ee' : '#2b2b26';
  scene.background = new THREE.Color(bg);
  backdrop.material.color.set(bg);
  typePlane.material.map?.dispose();
  typePlane.material.map = textureFromCanvas(2048, 480, (ctx, w, h) => {
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '390px Blanquotey'; ctx.fillText('Kysoul', w / 2, h * .52, w * .95);
  });
  typePlane.material.needsUpdate = true;
  testPlane.material.map?.dispose();
  testPlane.material.map = textureFromCanvas(1024, 320, (ctx, w, h) => {
    ctx.fillStyle = ink; ctx.font = '24px Arial'; ctx.fillText('REFRACTION / OPTICAL TEST', 30, 42);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 2 ? (state.dark ? '#26212e' : '#faf7ed') : ink; ctx.fillRect(30 + i * 25, 76, 25, 135);
    }
    ctx.fillStyle = '#c45a37'; ctx.beginPath(); ctx.arc(821, 142, 85, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink; ctx.font = '20px Arial'; ctx.fillText('01  /  SHAPE  ×  LIGHT  ×  SPACE', 30, 276);
  });
  testPlane.material.needsUpdate = true;
  floor.material.color.set(state.dark ? '#191520' : '#e1ddd2');
  lines.material.color.set(state.dark ? '#393040' : '#cbc6b9');
  light.intensity = state.dark ? 2.3 : 3.1;
  viewport.classList.toggle('dark', state.dark);
  $('#environment-label').textContent = state.dark ? 'DARK VIOLET · STUDIO LIGHT' : 'WARM WHITE · STUDIO LIGHT';
  syncButtons('[data-theme]', 'theme', state.dark ? 'dark' : 'light');
}

function syncButtons(selector, key, value) {
  document.querySelectorAll(selector).forEach(b => {
    const active = b.dataset[key] === value;
    b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active));
  });
}

function layout() {
  const assembly = state.study === 'assembly';
  const letters = state.study === 'fracture';
  glasses.forEach(g => { g.visible = assembly ? ['fluted','wave','optical'].includes(g.options.type) : g.options.type === state.study; });
  playing = false;
  $('#fracture-controls').hidden = !letters;
  $('#fracture-play').textContent = '播放裂解';
  $('#motion').disabled = letters || reduced.matches;
  typePlane.visible = testPlane.visible = knot.visible = !letters;
  fracture.visible = letters;
  $('#form').disabled=letters || state.study==='optical';
  $('#density').disabled=!['assembly','fluted','hybrid'].includes(state.study);
  $('#frequency').disabled=!['assembly','wave','hybrid'].includes(state.study);
  $('#thickness').disabled=letters;
  setProgress(progress);
  const poses = assembly ? [
    { position: [-2.18, .42, .45], rotation: [-.08, .23, -.13], width: 2.75, height: 4.35 },
    { position: [.9, -.48, 1.25], rotation: [.15, -.3, .16], width: 3.6, height: 2.75 },
    { position: [1.98, 1.03, .34], rotation: [.18, -.38, -.24], width: 2.32, height: 2.06 },
  ] : [
    { position: [-.2, .18, .7], rotation: [-.04, .13, -.065], width: 3.9, height: 4.8 },
    { position: [0, .1, 1.0], rotation: [.06, -.14, .035], width: 4.8, height: 3.8 },
    { position: [.0, .32, .95], rotation: [.08, -.26, -.16], width: 4.42, height: 2.64 },
  ];
  poses.push({position:[-.18,.22,.85], rotation:[-.08,.16,-.16], width:3.65,height:4.48});
  poses.push({position:[-.16,.12,.9],rotation:[.07,-.22,.09],width:3.74,height:3.02});
  glasses.forEach((g, i) => { g.update(poses[i]); g.userData.base = g.position.clone(); g.userData.rotation = g.rotation.clone(); });
  photo.position.set(assembly ? -1.65 : -1.4, assembly ? .75 : .65, -1.4);
  photo.scale.setScalar(assembly ? 1 : .92);
  typePlane.position.set(assembly ? .15 : .1, assembly ? -.15 : -.35, -1.35);
  testPlane.position.set(assembly ? 1.05 : 1.1, -2.22, -1.36);
  knot.position.set(assembly ? 2.45 : 1.3, assembly ? .35 : .85, -.36);
  knot.scale.setScalar(assembly ? .55 : .68);
  if (letters) {
    photo.position.set(.9,.25,-1.4);
    photo.scale.set(1.31,1.17,1);
  }
  const idx = ['fluted','wave','optical','assembly','hybrid','fracture','hammered'].indexOf(state.study);
  $('#scene-number').textContent = 'STUDY 0' + (idx + 1);
  $('#scene-title').textContent = ['瓦楞玻璃 / Fluted','波浪玻璃 / Wave','切面透镜 / Optical','空间组合 / Assembly','波纹瓦楞 / Folded Reed','字母裂解 / Fracture','锤纹玻璃 / Hammered'][idx];
  $('#material-note').textContent = descriptions[state.study];
  syncButtons('[data-study]', 'study', state.study); invalidate();
}

function setView(view) {
  state.view = view;
  orbit.yaw = view === 'angle' ? .36 : view === 'edge' ? .86 : 0;
  orbit.pitch = view === 'angle' ? .13 : view === 'edge' ? .06 : 0;
  orbit.distance = 12.5;
  syncButtons('[data-view]', 'view', view); invalidate();
}

function updateCamera() {
  const narrow = camera.aspect < 1;
  const distance = orbit.distance * (narrow ? 1.17 / camera.aspect : 1);
  camera.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * distance,
    Math.sin(orbit.pitch) * distance, Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * distance);
  camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
}

function render(time = 0) {
  raf = 0;
  if (disposed || document.hidden || !onScreen || contextLost) return;
  const started = performance.now();
  if (state.study === 'fracture' && playing && lastTime) {
    setProgress(progress + Math.max(0,time-lastTime)/3300);
    if (progress >= 1) {
      playing=false;
      $('#fracture-play').textContent='重播裂解';
    }
  }
  if (state.moving && state.study !== 'fracture' && !reduced.matches) {
    if (lastTime) movingTime += Math.min(.05, (time - lastTime) / 1000);
    glasses.forEach((g, i) => {
      g.position.copy(g.userData.base); g.rotation.copy(g.userData.rotation);
      g.position.x += Math.sin(movingTime * .52 + i * 1.2) * .65;
      g.position.y += Math.sin(movingTime * .38 + i) * .13;
      g.rotation.y += Math.sin(movingTime * .32 + i) * .16;
    });
  }
  lastTime = time; updateCamera();
  composer.render(scene, camera, state.study === 'fracture' ? [fracture] : glasses, state.dark, !state.compare);
  lastFrameMs = performance.now() - started; frameCount++;
  canvas.dataset.ready = 'true';
  if (playing || (state.moving && state.study !== 'fracture' && !reduced.matches)) invalidate();
}
function invalidate() { if (!raf && !disposed) raf = requestAnimationFrame(render); }

function resize() {
  if (!composer) return;
  const { width, height } = viewport.getBoundingClientRect();
  camera.aspect = width / height; camera.updateProjectionMatrix();
  composer.setSize(width, height); invalidate();
}

function updateParameters() {
  for (const g of glasses) {
    const type = g.options.type;
    g.update({
      refractionStrength: state.strength * (type === 'fluted' ? .52 : type === 'hybrid' ? .68 : 1),
      fluteDepth: (type === 'hybrid' ? .013 : .017) * state.form,
      hammerDepth:.061*state.form, fluteDensity: state.density, waveAmplitude: (type === 'hybrid' ? .21 : .16) * state.form,
      waveFrequency: type === 'hybrid' ? state.frequency*.70 : state.frequency,
      thickness: (type === 'optical' ? .54 : type === 'wave' ? .19 : .18) * state.thickness,
      ior: state.ior, roughness: state.roughness,
    });
  }
  fracture.update({refractionStrength:state.strength,ior:state.ior,roughness:state.roughness});
  invalidate();
}

function setProgress(value) {
  progress=THREE.MathUtils.clamp(value,0,1);
  fracture.setProgress(progress);
  $('#fracture-progress').value=Math.round(progress*100);
  $('#fracture-stage').textContent=progress===0 ? '完整字形' : progress<=.32 ? '字距拉开' : progress<1 ? '笔画裂解' : '玻璃碎片';
}

function saveFrame() {
  render(performance.now());
  const a = document.createElement('a'); a.download = `kysoul-${state.study}-${state.dark ? 'dark' : 'light'}-${state.view}.png`;
  a.href = canvas.toDataURL('image/png'); a.click();
}

function bindControls() {
  $('#fracture-progress').addEventListener('input', e => {
    playing=false; $('#fracture-play').textContent='播放裂解';
    setProgress(Number(e.target.value)/100); invalidate();
  });
  $('#fracture-play').disabled=reduced.matches;
  $('#fracture-play').addEventListener('click', () => {
    if (!playing && progress>=1) setProgress(0);
    playing=!playing; lastTime=0;
    $('#fracture-play').textContent=playing?'暂停':'继续播放'; invalidate();
  });
  document.querySelectorAll('[data-study]').forEach(b => b.addEventListener('click', () => {
    state.study = b.dataset.study; movingTime = 0; layout();
  }));
  document.querySelectorAll('[data-theme]').forEach(b => b.addEventListener('click', () => { state.dark = b.dataset.theme === 'dark'; updateContent(); invalidate(); }));
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  for (const [key, decimals] of [['strength',2],['form',2],['density',0],['frequency',2],['thickness',2],['ior',2],['roughness',3]]) {
    $('#' + key).addEventListener('input', e => {
      state[key] = Number(e.target.value); $('#' + key + '-value').value = state[key].toFixed(decimals); updateParameters();
    });
  }
  $('#quality').value = state.quality;
  $('#quality').addEventListener('change', e => {
    state.quality = e.target.value; composer.dispose(); composer = new GlassRenderer(renderer, state.quality);
    glasses.forEach(g => g.update({ quality: state.quality })); fracture.update({quality:state.quality}); resize();
  });
  $('#motion').addEventListener('click', () => {
    state.moving = !state.moving; $('#motion').setAttribute('aria-pressed', String(state.moving));
    $('#motion').textContent = state.moving ? 'Ⅱ 暂停移动' : '↔ 玻璃移动'; lastTime = 0; invalidate();
  });
  if (reduced.matches) { $('#motion').disabled = true; $('#motion').title = '已遵循系统减少动态效果设置'; }
  $('#compare').addEventListener('click', () => {
    state.compare = !state.compare; $('#compare').setAttribute('aria-pressed', String(state.compare));
    $('#compare').textContent = state.compare ? '◎ 恢复玻璃' : '◎ 无玻璃对照'; invalidate();
  });
  $('#capture').addEventListener('click', saveFrame);
  $('#reset').addEventListener('click', () => {
    Object.assign(state, { strength:1, form:1, density:24, frequency:2.1, thickness:1, ior:1.5, roughness:.035, compare:false, moving:false });
    for (const key of ['strength','form','density','frequency','thickness','ior','roughness']) {
      $('#' + key).value = state[key]; $('#' + key + '-value').value = key === 'density' ? state[key] : state[key].toFixed(key === 'roughness' ? 3 : 2);
    }
    $('#motion').setAttribute('aria-pressed','false'); $('#motion').textContent = '↔ 玻璃移动';
    $('#compare').setAttribute('aria-pressed','false'); $('#compare').textContent = '◎ 无玻璃对照';
    setProgress(0); updateParameters(); layout(); setView('front');
  });
  canvas.addEventListener('pointerdown', e => {
    dragging = { x:e.clientX, y:e.clientY, yaw:orbit.yaw, pitch:orbit.pitch };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    orbit.yaw = THREE.MathUtils.clamp(dragging.yaw - (e.clientX - dragging.x) * .004, -1.1, 1.1);
    orbit.pitch = THREE.MathUtils.clamp(dragging.pitch + (e.clientY - dragging.y) * .003, -.45, .45);
    state.view = 'custom'; syncButtons('[data-view]','view','custom'); invalidate();
  });
  canvas.addEventListener('pointerup', () => { dragging = null; });
  canvas.addEventListener('pointercancel', () => { dragging = null; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); orbit.distance = THREE.MathUtils.clamp(orbit.distance + e.deltaY * .006, 9, 18); invalidate();
  }, { passive:false });
  canvas.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowLeft') orbit.yaw -= .08; if (e.key === 'ArrowRight') orbit.yaw += .08;
    if (e.key === 'ArrowUp') orbit.pitch += .05; if (e.key === 'ArrowDown') orbit.pitch -= .05;
    if (e.key === '+') orbit.distance -= .5; if (e.key === '-') orbit.distance += .5;
    orbit.yaw = THREE.MathUtils.clamp(orbit.yaw,-1.1,1.1); orbit.pitch = THREE.MathUtils.clamp(orbit.pitch,-.45,.45);
    orbit.distance = THREE.MathUtils.clamp(orbit.distance,9,18); invalidate();
  });
  document.addEventListener('visibilitychange', () => { lastTime = 0; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else invalidate(); });
}

async function init() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false, powerPreference:'high-performance' });
    renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const message = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].filter(Boolean).join('\n');
      shaderErrors.push(message); console.error(message);
    };
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
    renderer.info.autoReset = false;
    composer = new GlassRenderer(renderer, state.quality);
    await document.fonts.load('100px Blanquotey');
    const image = await new THREE.TextureLoader().loadAsync('../../assets/photos/fujim-1600.jpg');
    image.colorSpace = THREE.SRGBColorSpace; image.anisotropy = 4; assets.add(image);
    // Crop a panoramic photograph to a readable specimen, without fetching new media.
    image.repeat.set(.56, 1); image.offset.set(.22, 0);
    photo = plane(5.5, 3.15, image);
    backdrop = new THREE.Mesh(new THREE.PlaneGeometry(100,70),new THREE.MeshBasicMaterial());
    backdrop.position.z=-1.45; scene.add(backdrop);
    typePlane = plane(8.5, 1.99, null); testPlane = plane(4.2, 1.31, null);
    typePlane.material.alphaTest = .08; testPlane.material.alphaTest = .08;
    knot = new THREE.Mesh(new THREE.TorusKnotGeometry(.65,.21,120,20,2,3), new THREE.MeshStandardMaterial({ color:'#b35330', roughness:.32, metalness:.12 }));
    knot.rotation.set(.4, .55, -.3); scene.add(knot);
    const ambient = new THREE.HemisphereLight('#e9e4ff','#8c796b', 2.4); scene.add(ambient);
    light = new THREE.DirectionalLight('#fff6e9',3.1); light.position.set(-3,6,5); scene.add(light);
    const fill = new THREE.DirectionalLight('#aca2d4',1.3); fill.position.set(4,1,-1); scene.add(fill);
    floor = new THREE.Mesh(new THREE.PlaneGeometry(200,200), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2; floor.position.y = -3; scene.add(floor);
    const gridPoints = [];
    for (let i=-8; i<=8; i+=2) { gridPoints.push(i,-2.99,-8,i,-2.99,8,-8,-2.99,i,8,-2.99,i); }
    lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(gridPoints,3)),new THREE.LineBasicMaterial()); scene.add(lines);
    glasses.push(new ArtGlass({ type:'fluted', refractionStrength:.45, quality:state.quality }),
      new ArtGlass({ type:'wave', thickness:.19, quality:state.quality }),
      new ArtGlass({ type:'optical', thickness:.54, bevel:.22, edgeColor:'#a5b9b6', quality:state.quality }),
      new ArtGlass({ type:'hybrid', fluteDepth:.013, waveAmplitude:.21, waveFrequency:1.47, quality:state.quality }),
      new ArtGlass({type:'hammered',quality:state.quality,hammerDepth:.061}));
    fracture = new LetterFracture({quality:state.quality});
    updateParameters();
    if (!descriptions[state.study]) state.study = 'assembly';
    updateContent(); layout(); setView(state.view); bindControls();
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(viewport); resize();
    intersectionObserver = new IntersectionObserver(entries => {
      onScreen=entries[0].isIntersecting; lastTime=0;
      if(onScreen) invalidate(); else {cancelAnimationFrame(raf);raf=0;}
    }); intersectionObserver.observe(viewport);
    $('#loading').hidden = true;
    // Read-only diagnostics and deterministic specimen controls for visual acceptance.
    window.glassLab = {
      get state() { return { ...state }; },
      get errors() { return shaderErrors.slice(); },
      get metrics() { return { frameCount, lastFrameMs:Math.round(lastFrameMs*100)/100, resolution:[composer.width,composer.height],
        triangles:[...glasses,fracture].filter(g=>g.visible).reduce((n,g)=>n+(g.geometry.index || g.geometry.attributes.position).count/3,0), quality:state.quality,
        renderer:renderer.info.render, memory:renderer.info.memory }; },
      select(study) { state.study = study; layout(); },
      theme(dark) { state.dark = dark; updateContent(); invalidate(); },
      view:setView,
      fractureProgress(value) { playing=false; setProgress(value); invalidate(); },
      camera(yaw, pitch = 0) { orbit.yaw=yaw;orbit.pitch=pitch;invalidate(); },
      debug(mode) { glasses.forEach(g => { g.material.uniforms.uDebug.value=mode; }); invalidate(); },
      compare(enabled) { state.compare=enabled; invalidate(); },
      pose(index, position, rotation) { glasses[index].update({ ...(position ? {position} : {}), ...(rotation ? {rotation} : {}) }); invalidate(); },
      objectDepth(z) { knot.position.z=z;invalidate(); },
      render:() => render(performance.now()),
      async benchmark(count=30) {
        const samples=[];const gl=renderer.getContext();
        for(let i=0;i<count;i++) {const start=performance.now(); render(performance.now());gl.finish();samples.push(performance.now()-start);await new Promise(r=>setTimeout(r,0));}
        samples.sort((a,b)=>a-b);return {frames:count,medianMs:samples[Math.floor(count*.5)],p95Ms:samples[Math.floor(count*.95)],resolution:[composer.width,composer.height]};
      },
    };
  } catch (error) {
    console.error('Glass preview initialization failed', error);
    $('#loading').hidden = true; $('#failure').hidden = false;
  }
}

function dispose() {
  if (disposed) return; disposed = true; cancelAnimationFrame(raf);
  resizeObserver?.disconnect(); intersectionObserver?.disconnect();
  glasses.forEach(g => g.dispose()); fracture?.dispose(); composer?.dispose();
  scene.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
  assets.forEach(t => t.dispose()); renderer?.dispose();
}
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); contextLost=true; cancelAnimationFrame(raf); raf=0; $('#failure').hidden=false; });
canvas.addEventListener('webglcontextrestored', () => location.reload());
window.addEventListener('pagehide', e => { if (!e.persisted) dispose(); });
init();
