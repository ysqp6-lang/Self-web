// IDs correspond to the work anchors in the gallery. Edition 01 is also
// reachable via #works. Focus uses CSS object-position, measured from the top.
const exhibits = new URL('../../assets/exhibits/', import.meta.url);

export const WORKS = [
  {id: 'eclipse', title: '日食加载动画', edition: '01', aspect: 1.6},
  {id: 'vortex', title: '涡流像素化着色器', edition: '02', aspect: 1.6},
  {id: 'legacy', title: '2025 版封面', edition: '03', aspect: 1.6},
  {id: 'fuji', title: '富士山', edition: '04', aspect: 2.03},
  {id: 'color-studio', title: 'KyFold Color Studio', edition: '05', aspect: 1.6},
  {id: 'kyremote', title: 'KyRemote', edition: '06', aspect: .625, holoStrength: .68},
  {id: 'ai-notes', title: 'AI 随记', edition: '07', aspect: 1.6, holoStrength: .55},
  {id: 'kydecision', title: 'Kev & Laya', edition: '08', aspect: 1.6, holoStrength: .63},
].map(work => ({...work, src: new URL(work.id + '.webp', exhibits).href}));

// Each successful call returns a fitted, caller-owned texture. Looking up a
// title or a poster does not download any cover or initialize the renderer.
export async function loadWorkTexture(work, {maxWidth = 1024, maxAnisotropy = 4} = {}) {
  const image = new Image();
  image.decoding = 'async';
  image.src = work.src;
  const [T] = await Promise.all([import('../../js/glass/vendor/three.module.min.js'), image.decode()]);
  const ratio = image.naturalWidth / image.naturalHeight;
  let source = image;
  if (image.naturalWidth > maxWidth) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(maxWidth));
    canvas.height = Math.max(1, Math.round(canvas.width / ratio));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    source = canvas;
  }
  const texture = new T.Texture(source);
  const [x, y] = work.focus || [.5, .5];
  texture.repeat.set(Math.min(1, work.aspect / ratio), Math.min(1, ratio / work.aspect));
  texture.offset.set((1 - texture.repeat.x) * x, (1 - texture.repeat.y) * (1 - y));
  texture.updateMatrix();
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(4, maxAnisotropy));
  texture.needsUpdate = true;
  return texture;
}
