// 作品卡面印版。三张卡面是算出来的（日食、涡流、Kev & Laya 的去字），其余五张直接用样式排版。
// 全部画完后在 <html> 上写 data-ready，拍摄脚本等这个标记。

const plate = new URLSearchParams(location.search).get('plate');
for (const section of document.querySelectorAll('.plate')) {
  const frame = section.parentElement;
  frame.style.setProperty('--w', section.dataset.w);
  frame.style.setProperty('--h', section.dataset.h);
  section.style.setProperty('--w', section.dataset.w);
  section.style.setProperty('--h', section.dataset.h);
  frame.parentElement.classList.toggle('on', section.id === plate);
}
document.body.classList.toggle('print', Boolean(plate));

const TAU = Math.PI * 2;
function random(seed) {
  let s = seed >>> 0;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296);
}
async function picture(src) {
  const img = new Image();
  img.src = new URL(src, import.meta.url).href;
  await img.decode();
  return img;
}
// 暗部的大面积渐变压成 WebP 会出色带：叠一层很轻的颗粒
function grain(ctx, w, h, amount, seed) {
  const data = ctx.getImageData(0, 0, w, h), px = data.data, rnd = random(seed);
  for (let i = 0; i < px.length; i += 4) {
    const n = (rnd() - .5) * amount;
    px[i] += n; px[i + 1] += n; px[i + 2] += n;
  }
  ctx.putImageData(data, 0, 0);
}

/* 01 · 日食：食甚。月面居中，日冕向一条倾斜的轴线两侧拉长。 */
function paintEclipse(canvas) {
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2, R = 152, rnd = random(20250921);
  ctx.fillStyle = '#010206';
  ctx.fillRect(0, 0, W, H);
  const sky = ctx.createRadialGradient(cx, cy, 0, cx, cy, 980);
  sky.addColorStop(0, 'rgba(30, 36, 70, .95)');
  sky.addColorStop(.42, 'rgba(12, 15, 34, .8)');
  sky.addColorStop(1, 'rgba(1, 2, 6, 0)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 46; i++) {
    const x = rnd() * W, y = rnd() * H, far = Math.hypot(x - cx, y - cy) / R;
    if (far < 3.1) continue;
    ctx.fillStyle = 'rgba(226, 232, 255, ' + (.10 + .42 * rnd() * rnd()).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(x, y, .5 + 1.1 * rnd(), 0, TAU); ctx.fill();
  }

  // 外冕：沿赤道方向的长流束 + 两极的短羽
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  ctx.filter = 'blur(22px)';
  const axis = -.33;
  for (let i = 0; i < 30; i++) {
    const polar = i % 5 === 4;
    const side = i % 2 ? Math.PI : 0;
    const angle = axis + side + (polar ? Math.PI / 2 : 0) + (rnd() - .5) * (polar ? .9 : .62);
    const reach = R * (polar ? 1.5 + .5 * rnd() : 2.3 + 1.5 * rnd());
    const spread = (polar ? .10 : .13) + .10 * rnd();
    ctx.fillStyle = 'rgba(244, 236, 220, ' + (polar ? .09 : .13).toFixed(2) + ')';
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle - spread) * R * .96, Math.sin(angle - spread) * R * .96);
    ctx.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    ctx.lineTo(Math.cos(angle + spread) * R * .96, Math.sin(angle + spread) * R * .96);
    ctx.closePath(); ctx.fill();
  }
  ctx.filter = 'none';
  // 内冕：贴着月缘最亮，向外很快衰减
  const glow = ctx.createRadialGradient(0, 0, R * .96, 0, 0, R * 3.3);
  glow.addColorStop(0, 'rgba(255, 251, 240, 1)');
  glow.addColorStop(.06, 'rgba(255, 247, 230, .86)');
  glow.addColorStop(.2, 'rgba(244, 232, 208, .40)');
  glow.addColorStop(.46, 'rgba(206, 196, 186, .12)');
  glow.addColorStop(1, 'rgba(150, 150, 170, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, R * 3.3, 0, TAU); ctx.fill();
  ctx.restore();

  // 月面：比太阳略大一圈，边缘收得很干净
  ctx.save();
  ctx.translate(cx, cy);
  const moon = ctx.createRadialGradient(-R * .28, -R * .34, R * .1, 0, 0, R * 1.05);
  moon.addColorStop(0, '#0b0d17');
  moon.addColorStop(.7, '#05060c');
  moon.addColorStop(1, '#020309');
  ctx.fillStyle = moon;
  ctx.beginPath(); ctx.arc(0, 0, R * 1.045, 0, TAU); ctx.fill();
  ctx.filter = 'blur(1.4px)';
  ctx.strokeStyle = 'rgba(255, 244, 226, .92)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0, 0, R * 1.045 + 1.6, 0, TAU); ctx.stroke();
  ctx.restore();

  grain(ctx, W, H, 7, 7);
}

/* 02 · 涡流：同一套算法（js/home.js 的片元着色器）作用在一组同心弧线上，定格在指针划过的一帧。
   不再用封面的字和山做底图（那是 03 的画面）：弧线像水面的波纹，被按格子推开、塌成马赛克，
   推得越狠的地方墨色越偏朱红。 */
function paintVortex(canvas) {
  const W = canvas.width, H = canvas.height;
  const source = document.createElement('canvas');
  source.width = W; source.height = H;
  const s = source.getContext('2d');
  s.fillStyle = '#fff';
  s.fillRect(0, 0, W, H);
  // 圆心在画面外的左下方，所以卡面上只看到一排缓缓弯曲的弧
  const ox = -260, oy = 1250, pitch = 96;
  s.strokeStyle = '#000';
  s.lineWidth = pitch * .4;
  for (let r = pitch; r < 2600; r += pitch) {
    s.beginPath(); s.arc(ox, oy, r, 0, TAU); s.stroke();
  }

  const from = s.getImageData(0, 0, W, H).data;
  const ctx = canvas.getContext('2d'), out = ctx.createImageData(W, H), to = out.data;
  const rows = 16, cols = Math.round(rows * W / H), aspect = W / H;
  const mouse = [.56, .48], dir = [.13, -.05], strength = 1.5, range = .7;
  const mosaic = Math.min(1, Math.hypot(dir[0] * aspect, dir[1]) * 3.6);
  const paper = [246, 243, 236], dark = [22, 21, 20], hot = [232, 71, 28];
  const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + .5) / W, v = (y + .5) / H;
      const cu = (Math.floor(u * cols) + .5) / cols, cv = (Math.floor(v * rows) + .5) / rows;
      const reach = 1 - smooth(Math.hypot((cu - mouse[0]) * aspect, cv - mouse[1]) / range);
      const m = reach * mosaic;
      // 着色器里是「这个像素去哪儿取样」：取样点被推向指针来的方向
      const su = Math.min(1, Math.max(0, u + (cu - u) * m - reach * dir[0] * strength));
      const sv = Math.min(1, Math.max(0, v + (cv - v) * m - reach * dir[1] * strength));
      const fx = Math.min(W - 1.001, su * W - .5), fy = Math.min(H - 1.001, sv * H - .5);
      const x0 = Math.max(0, Math.floor(fx)), y0 = Math.max(0, Math.floor(fy));
      const ax = Math.max(0, fx - x0), ay = Math.max(0, fy - y0);
      const a = (y0 * W + x0) * 4, b = a + 4, c = a + W * 4, d = c + 4, o = (y * W + x) * 4;
      const white = ((from[a] * (1 - ax) + from[b] * ax) * (1 - ay) + (from[c] * (1 - ax) + from[d] * ax) * ay) / 255;
      const heat = smooth((reach - .22) / .5);
      for (let k = 0; k < 3; k++) {
        const line = dark[k] + (hot[k] - dark[k]) * heat;
        to[o + k] = line + (paper[k] - line) * white;
      }
      to[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}

/* 08 · Kev & Laya：沿用原来的渲染图，把印在地面上的两组名字抹平，再整体放大一点。
   地面是平滑的影棚渐变，逐行在字两侧取色横向补过去即可。 */
async function paintDecision(canvas) {
  const render = await picture('../../assets/works/kydecision-render.webp');
  const W = canvas.width, H = canvas.height;
  const flat = document.createElement('canvas');
  flat.width = W; flat.height = H;
  const f = flat.getContext('2d', { willReadFrequently: true });
  f.drawImage(render, 0, 0, W, H);
  const data = f.getImageData(0, 0, W, H), px = data.data, rnd = random(8);
  for (const [x0, y0, x1, y1] of [[70, 676, 290, 842], [700, 676, 930, 842]]) {
    for (let y = y0; y < y1; y++) {
      const left = [0, 0, 0], right = [0, 0, 0];
      for (let k = 0; k < 12; k++) for (let c = 0; c < 3; c++) {
        left[c] += px[(y * W + x0 - 1 - k) * 4 + c] / 12;
        right[c] += px[(y * W + x1 + k) * 4 + c] / 12;
      }
      for (let x = x0; x < x1; x++) {
        const t = (x - x0) / (x1 - x0), n = (rnd() - .5) * 1.6, o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) px[o + c] = left[c] + (right[c] - left[c]) * t + n;
      }
    }
  }
  f.putImageData(data, 0, 0);
  const zoom = 1.085, sw = W / zoom, sh = H / zoom;
  canvas.getContext('2d').drawImage(flat, (W - sw) * .5, 4, sw, sh, 0, 0, W, H);
}

const stills = [...document.querySelectorAll('.plate img')].map(img => img.decode());
paintEclipse(document.querySelector('#eclipse canvas'));
paintVortex(document.querySelector('#vortex canvas'));
await Promise.all([
  paintDecision(document.querySelector('#kydecision canvas')),
  ...stills,
]);
document.documentElement.dataset.ready = '1';
