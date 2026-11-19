// The authored cover and the linked work grid are ready before the gallery loads.
(() => {
  const face = new URLSearchParams(location.search).get('studyFace');
  const frontFinish = ['plain','satin','orbit','ribbon','holo'].includes(face) ? face : 'holo-ribbon';
  document.documentElement.classList.toggle('ribbon-only', frontFinish === 'ribbon');
  const staticPrints = document.querySelectorAll('.card-media picture > source');
  function showPrints(staticMode) {
    const media = staticMode && frontFinish === 'holo-ribbon' ? 'all' : 'not all';
    for (const source of staticPrints) source.media = media;
  }
  for (const source of staticPrints) {
    source.nextElementSibling.addEventListener('error', () => {
      if (source.media === 'all') source.media = 'not all';
    });
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let release, generation = 0;
  async function sync() {
    const id = ++generation;
    release?.(); release = null;
    const staticMode = motion.matches || location.protocol === 'file:';
    showPrints(staticMode);
    if (staticMode) return;
    try {
      const { mountGallery } = await import('./orbit-gallery.js?v=guided-glass');
      if (id !== generation) return;
      const dispose = await mountGallery(() => id === generation, {
        frontFinish,
        onUnavailable() { if (id === generation) showPrints(true); }
      });
      if (id === generation) release = dispose; else dispose?.();
    } catch (error) {
      if (id === generation) showPrints(true);
      console.warn('Kysoul gallery', error);
    }
  }
  motion.addEventListener('change', sync);
  window.addEventListener('pagehide', e => {
    if (!e.persisted) { generation++; release?.(); }
  });
  sync();
})();
