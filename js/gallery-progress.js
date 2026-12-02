// The gallery's progress reads as an eclipse. The moon enters from the upper
// right, the way each work does, and crosses a vermilion sun as the works go by.
// On the last work it reaches totality and the corona shows. Each tick around
// the dial is one work and jumps to it.
const SVG = 'http://www.w3.org/2000/svg';
const SUN = 13.5, MOON = 14.2, ENTRY = -40 * Math.PI / 180;

function shape(name, attributes, parent) {
  const node = document.createElementNS(SVG, name);
  for (const key in attributes) node.setAttribute(key, attributes[key]);
  parent?.append(node);
  return node;
}
const polar = (radius, angle) => (radius * Math.cos(angle)).toFixed(2) + ' ' + (radius * Math.sin(angle)).toFixed(2);

export function createProgress(panel, cards, select) {
  const count = cards.length;
  const nav = document.createElement('nav');
  nav.className = 'orbit-dial';
  nav.setAttribute('aria-label', '作品进度');
  const name = document.createElement('p');
  name.className = 'dial-name';
  name.setAttribute('aria-hidden', 'true');

  const svg = shape('svg', { viewBox: '-40 -40 80 80' });
  const defs = shape('defs', {}, svg);
  const mask = shape('mask', { id: 'orbit-dial-bite', maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: 80, height: 80 }, defs);
  shape('rect', { x: -40, y: -40, width: 80, height: 80, fill: '#fff' }, mask);
  const moon = shape('circle', { r: MOON, fill: '#000' }, mask);
  const glow = shape('radialGradient', { id: 'orbit-dial-corona' }, defs);
  // The corona starts at the moon's limb: the disc itself stays empty.
  for (const [offset, opacity] of [[0, 0], [.6, 0], [.64, .85], [.76, .28], [1, 0]]) {
    shape('stop', { offset, 'stop-color': 'currentColor', 'stop-opacity': opacity }, glow);
  }
  const corona = shape('circle', { class: 'corona', r: 22, fill: 'url(#orbit-dial-corona)' }, svg);
  shape('circle', { class: 'sun', r: SUN, mask: 'url(#orbit-dial-bite)' }, svg);

  const half = Math.PI / count;
  const ticks = cards.map((card, i) => {
    const title = card.querySelector('.num').textContent.trim() + '  ' + card.querySelector('h3').textContent.trim();
    const link = shape('a', { href: '#' + card.id, 'aria-label': title }, svg);
    const at = -Math.PI / 2 + i * 2 * half;
    // An invisible wedge gives each hairline tick a usable target.
    shape('path', { class: 'hit', d: 'M' + polar(17, at - half) + 'L' + polar(40, at - half) +
      'A40 40 0 0 1 ' + polar(40, at + half) + 'L' + polar(17, at + half) + 'A17 17 0 0 0 ' + polar(17, at - half) + 'Z' }, link);
    const turn = shape('g', { transform: 'rotate(' + (i * 360 / count).toFixed(2) + ')' }, link);
    shape('line', { class: 'tick', x1: 0, y1: -22.5, x2: 0, y2: -27.5 }, turn);
    link.addEventListener('click', event => { event.preventDefault(); select(i); });
    const show = () => { name.textContent = title; nav.classList.add('has-name'); };
    const hide = () => nav.classList.remove('has-name');
    link.addEventListener('pointerenter', show);
    link.addEventListener('pointerleave', hide);
    link.addEventListener('focus', show);
    link.addEventListener('blur', hide);
    return link;
  });

  nav.append(name, svg);
  panel.append(nav);

  let shown = -1, current = -1;
  return {
    update(clock, visibility) {
      nav.classList.toggle('is-on', visibility > .6);
      const p = Math.min(1, Math.max(0, clock / (count - 1)));
      if (Math.abs(p - shown) > .0004) {
        shown = p;
        const distance = (SUN + MOON + 1.5) * (1 - p);
        moon.setAttribute('cx', (distance * Math.cos(ENTRY)).toFixed(2));
        moon.setAttribute('cy', (distance * Math.sin(ENTRY)).toFixed(2));
        const total = Math.min(1, Math.max(0, (p - .93) / .07));
        corona.style.opacity = (total * total * (3 - 2 * total)).toFixed(3);
      }
      const index = Math.min(count - 1, Math.max(0, Math.round(clock)));
      if (index !== current) {
        current = index;
        ticks.forEach((tick, i) => {
          tick.classList.toggle('is-past', i < index);
          tick.classList.toggle('is-current', i === index);
          if (i === index) tick.setAttribute('aria-current', 'true'); else tick.removeAttribute('aria-current');
        });
      }
    },
    dispose() { nav.remove(); }
  };
}
