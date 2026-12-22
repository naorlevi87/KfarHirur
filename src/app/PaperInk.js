// The canvas and the text sample the same field, in viewport coordinates.
// Use native text ranges so Hebrew shaping, selection and line wrapping stay intact.
const steps = 24;
const selector = 'main :is(h1,h2,h3,[data-paper-copy],[data-stay-readable])';
const skip = '[data-art-ignore], [data-voice-copy], [aria-hidden="true"], .tl-feature, .kig-share-card';

export function inkLevel(value, front, edge, from) {
  const t = Math.max(0, Math.min(1, (front - value + edge) / (2 * edge)));
  // Spend less time in low-contrast greys while keeping the whole turn smooth.
  const a = t * t * (3 - 2 * t);
  const amount = a * a * (3 - 2 * a);
  return Math.round(steps * (from === 'shay' ? 1 - amount : amount));
}

function makePalette() {
  const style = document.createElement('style');
  const colors = Array.from({length: steps + 1}, (_, n) => {
    const t = n / steps;
    const rgb = [23,26,72].map(x => Math.round(x + (255-x)*t)).join(' ');
    // An opposing edge keeps intermediate colors readable on the moving paper.
    const glow = Math.sin(t * Math.PI) ** .6;
    const edge = t < .45 ? '255 244 232' : '27 12 53';
    return '::highlight(kh-ink-'+n+') { color:rgb('+rgb+'); text-shadow:0 1px 1px rgb('+edge+' / '+glow+'), 0 -1px 2px rgb('+edge+' / '+glow+'), 0 0 4px rgb('+edge+' / '+glow*.8+'); }';
  });
  style.textContent = colors.join('\n');
  document.head.append(style);
  return style;
}

export function paperInk(root, from) {
  if (!window.Highlight || !CSS.highlights || matchMedia('(forced-colors: active)').matches) return null;
  const style = makePalette();
  const colors = Array.from({length:steps+1}, (_,n) => {
    const color = new Highlight();
    // The separately animated flying letter must still leave an empty slot.
    color.priority = -1;
    CSS.highlights.set('kh-ink-'+n, color);
    return color;
  });
  const cache = new Map();
  const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('he');
  function measure(el, rect) {
    const glyphs = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      // Headlines turn letter by letter. Keep short body words together.
      const body = el.hasAttribute('data-paper-copy');
      const pieces = body ? node.data.matchAll(/\S+/gu)
        : segmenter ? segmenter.segment(node.data) : node.data.matchAll(/./gu);
      for (const part of pieces) {
        const text = part.segment ?? part[0];
        if (!text.trim()) continue;
        const range = document.createRange();
        range.setStart(node, part.index);
        range.setEnd(node, part.index + text.length);
        const r = range.getBoundingClientRect();
        glyphs.push({ range, x:r.left + r.width/2 - rect.left, y:r.top + r.height/2 - rect.top });
      }
    }
    return { width:rect.width, height:rect.height, glyphs };
  }
  function reset() {
    cache.clear();
    colors.forEach(color => color.clear());
  }
  return {
    reset,
    update(bounds, values, mw, mh, threshold, edge) {
      for (const el of root.querySelectorAll(selector)) {
        if (el.closest(skip) || el.querySelector('[data-voice-copy]')) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom < bounds.top || r.top > bounds.bottom || !r.width || !r.height) continue;
        let entry = cache.get(el);
        if (!entry || entry.width !== r.width || entry.height !== r.height) {
          entry?.glyphs.forEach(g => g.color?.delete(g.range));
          entry = measure(el, r);
          cache.set(el, entry);
        }
        for (const g of entry.glyphs) {
          const u = (r.left + g.x - bounds.left) / bounds.width;
          const v = (r.top + g.y - bounds.top) / bounds.height;
          const x = Math.max(0, Math.min(mw-1, Math.floor(u*mw)));
          const y = Math.max(0, Math.min(mh-1, Math.floor(v*mh)));
          const color = colors[inkLevel(values[y*mw+x], threshold, edge, from)];
          if (color === g.color) continue;
          g.color?.delete(g.range);
          color.add(g.range);
          g.color = color;
        }
      }
    },
    clean() {
      colors.forEach((_, n) => CSS.highlights.delete('kh-ink-'+n));
      style.remove();
      cache.clear();
    }
  };
}
