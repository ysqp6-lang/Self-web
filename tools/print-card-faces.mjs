// Prints the eight card faces laid out in dev/faces/ into the files the site ships.
//
//   python3 -m http.server 4173 --bind 127.0.0.1      (in another terminal, from the repo root)
//   node tools/print-card-faces.mjs                    writes assets/exhibits/ and assets/cards/finished/
//   node tools/print-card-faces.mjs --out /tmp/faces   writes somewhere else for a look first
//   node tools/print-card-faces.mjs --only vortex       reprints a single face
//
// Needs Node 22+ (built-in fetch and WebSocket) and a local Chrome. No packages.
// CHROME=/path/to/chrome and FACES_URL=http://host:port/dev/faces/index.html override the defaults.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFlag = process.argv.indexOf('--out');
const out = outFlag > 0 ? resolve(process.argv[outFlag + 1]) : join(repo, 'assets');
const onlyFlag = process.argv.indexOf('--only');
const only = onlyFlag > 0 ? process.argv[onlyFlag + 1] : null;
const page = process.env.FACES_URL || 'http://127.0.0.1:4173/dev/faces/index.html';
const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// id, full-size print (also the Open Graph image of each work page), width of the lighter static print
const faces = [
  ['eclipse', 1440, 900, 1024], ['vortex', 1440, 900, 1024], ['legacy', 1440, 900, 1024],
  ['fuji', 1624, 800, 1024], ['color-studio', 1440, 900, 1024], ['kyremote', 900, 1440, 760],
  ['ai-notes', 1440, 900, 1024], ['kydecision', 1440, 900, 1024],
];

const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), 'kysoul-faces-'));
const chrome = spawn(chromePath, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--disable-gpu',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {}
  }
  if (!target) throw new Error('Chrome did not start: ' + chromePath);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((ok, fail) => {
    pending.set(++id, m => m.error ? fail(new Error(method + ': ' + m.error.message)) : ok(m.result));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ready = `new Promise((ok, fail) => {
    const started = Date.now();
    (function poll() {
      if (document.documentElement.dataset.ready) ok(true);
      else if (Date.now() - started > 20000) fail(new Error('plate never became ready'));
      else setTimeout(poll, 60);
    })();
  })`;
  await send('Page.enable');
  await send('Runtime.enable');

  async function print(face, width, height, pixels, file) {
    // The plate is always laid out at its full CSS size; the device scale decides the output pixels.
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: pixels / width, mobile: false });
    await send('Page.navigate', { url: page + '?plate=' + face });
    const result = await send('Runtime.evaluate', { expression: ready, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(face + ': ' + (result.exceptionDetails.exception?.description || 'not ready'));
    await sleep(150);
    const shot = await send('Page.captureScreenshot', { format: 'webp', quality: 90 });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(file.replace(repo + '/', ''), Math.round(Buffer.byteLength(shot.data, 'base64') / 1024) + ' KB');
  }

  if (only && !faces.some(face => face[0] === only)) throw new Error('Unknown face: ' + only);
  for (const [face, width, height, small] of faces) {
    if (only && face !== only) continue;
    await print(face, width, height, width, join(out, 'exhibits', face + '.webp'));
    await print(face, width, height, small, join(out, 'cards', 'finished', face + '.webp'));
  }
  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
