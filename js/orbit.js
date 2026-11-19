// The authored cover and the linked work grid are ready before the gallery loads.
(() => {
  const face = new URLSearchParams(location.search).get('studyFace');
  if (['plain','satin','orbit','holo'].includes(face)) document.documentElement.classList.add('alternate-card-study');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let release, generation = 0;
  async function sync() {
    const id = ++generation;
    release?.(); release = null;
    if (motion.matches || location.protocol === 'file:') return;
    try {
      const { mountGallery } = await import('./orbit-gallery.js?v=corner');
      if (id !== generation) return;
      const dispose = await mountGallery(() => id === generation);
      if (id === generation) release = dispose; else dispose?.();
    } catch (error) {
      console.warn('Kysoul gallery', error);
    }
  }
  motion.addEventListener('change', sync);
  window.addEventListener('pagehide', e => {
    if (!e.persisted) { generation++; release?.(); }
  });
  sync();
})();
