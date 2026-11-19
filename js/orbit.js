// The authored cover and the linked work grid are ready before the gallery loads.
(() => {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let release, generation = 0;
  async function sync() {
    const id = ++generation;
    release?.(); release = null;
    if (motion.matches || location.protocol === 'file:') return;
    try {
      const { mountGallery } = await import('./orbit-gallery.js?v=face-studies');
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
