import { useLayoutEffect, useRef } from 'react';
import { sampleSpine } from './timelinePath.js';
import { createBrushRenderer } from './BrushMaterial.js';

// Keep pressure and pigment grain in screen pixels at every camera scale.
const samples = sampleSpine(2400);
let length = 0;
const spine = samples.map((p, index) => {
  if (index) length += Math.hypot(p.x - samples[index - 1].x, p.y - samples[index - 1].y);
  const pressure = 0.5 + 0.5 * Math.sin(p.progress * Math.PI * 4.7 + 1.1);
  const accent = 0.5 + 0.5 * Math.sin(p.progress * Math.PI * 9.1 + 0.2);
  return { ...p, arc: length, w: 1.85 + 5.9 * pressure ** 0.85 * (0.53 + 0.47 * accent) };
});

export function TimelineBrushOverlay({ worldX, worldY, worldScale }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const parent = canvas.parentElement;
    let frame = 0;
    const invalidate = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const renderer = createBrushRenderer(canvas, invalidate);
    if (!renderer) return;
    const fallback = () => {
      delete parent.dataset.brushMaterialReady;
    };
    function draw() {
      frame = 0;
      const w = parent.clientWidth,
        h = parent.clientHeight;
      if (!w || !h) return;
      const x = worldX.get(),
        y = worldY.get(),
        scale = worldScale.get();
      const ink = getComputedStyle(canvas).color.match(/\d+/g);
      if (!ink) return fallback();
      if (renderer.render(spine, w, h, Math.min(2, devicePixelRatio), ink, x, y, scale)) {
        parent.dataset.brushMaterialReady = 'true';
      } else fallback();
    }
    // The same local wave drives the brush and the SVG fallback, including reversals.
    const observer = new MutationObserver(invalidate);
    observer.observe(canvas, { attributes: true, attributeFilter: ['style'] });
    observer.observe(parent.closest('.tl-feature'), {
      attributes: true,
      attributeFilter: ['data-mode'],
    });
    const resize = new ResizeObserver(invalidate);
    resize.observe(parent);
    const stops = [worldX, worldY, worldScale].map((value) => value.on('change', invalidate));
    canvas.addEventListener('webglcontextlost', fallback);
    invalidate();
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', fallback);
      observer.disconnect();
      resize.disconnect();
      stops.forEach((stop) => stop());
      renderer.dispose();
      fallback();
    };
  }, [worldX, worldY, worldScale]);
  return <canvas className="tl-brush-overlay" ref={ref} aria-hidden="true" />;
}
