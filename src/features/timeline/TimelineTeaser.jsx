import { publishedMoment } from './publishedMoment.js';
import { VoiceWave } from './VoiceWave.jsx';
import { useLayoutEffect, useRef } from 'react';


const clamp = (value, min, max) => Math.min(Math.max(value, min), max);


function teaserText(item, quote) {
  if (!item) return null;
  const first = item.content.text.trim().split(/\n|(?<=[.!?])\s/u)[0];
  return quote || (first.length > 82 ? first.slice(0,79).replace(/\s+\S*$/, '') + '…' : first);
}

export function TimelineTeaser({ item, items, worldX, worldY, worldScale, onExpand }) {
  const layer = useRef(null);
  const card = useRef(null);
  const {cover:photo, quote} = publishedMoment(item.blocks);
  const image = photo?.url;
  const teaser = teaserText(item, quote);
  const alternate = item.alternate && teaserText(item.alternate, publishedMoment(item.alternate.blocks).quote);
  const placement = useRef(null);
  useLayoutEffect(() => {
    const overlay = layer.current;
    const panel = card.current;
    const connector = overlay.querySelector('.tl-teaser-line');
    const ring = overlay.querySelector('.tl-teaser-ring');
    let frame = 0;
    const labels = [...overlay.parentElement.querySelectorAll('.tl-node[aria-expanded=false] text')];

    function position() {
      const { clientWidth: width, clientHeight: height } = overlay;
      const scale = worldScale.get();
      const panX = worldX.get();
      const panY = worldY.get();
      const x = item.x * scale + panX;
      const y = item.y * scale + panY;
      overlay.style.visibility = x >= 0 && x <= width && y >= 0 && y <= height ? 'visible' : 'hidden';
      const w = panel.offsetWidth;
      const h = panel.offsetHeight;
      const gap = 16;
      const neighbors = items.filter(other => other.id !== item.id).map(other => ({
        x: other.x * scale + panX,
        y: other.y * scale + panY,
      }));
      const controls = overlay.parentElement.querySelector('.tl-zoom-btns')?.getBoundingClientRect();
      const obstacles = labels.map(el => el.getAttribute('visibility') === 'hidden' ? null : el.getBoundingClientRect());
      const bounds = overlay.getBoundingClientRect();
      const candidates = [
        [x + gap, y - h + 22], [x - w - gap, y - h + 22],
        [x - w / 2, y - h - gap], [x - w / 2, y + gap],
        [x + gap, y - 22], [x - w - gap, y - 22],
        // On narrow screens the next label may sit under a centered card.
        // Slide along the same edge, keeping the connector clear of corners.
        [x - w + 24, y + gap], [x - 24, y + gap],
        [x - w + 24, y - h - gap], [x - 24, y - h - gap],
      ];
      if (controls) {
        const clearLeft = controls.right - bounds.left + 10;
        const above = controls.top - bounds.top - h - 10;
        candidates.push([clearLeft, y-h-gap], [clearLeft, y+gap], [x-w/2, above], [clearLeft, y-h/2]);
      }
      // Keep a valid placement when only the other voice's labels change.
      // During a pan or zoom, however, re-score freely as the map moves.
      const previous = placement.current;
      const stationary = previous && previous.x === x && previous.y === y &&
        previous.w === w && previous.h === h && previous.width === width && previous.height === height;
      const best = candidates.map(([left, top], index) => {
        left = clamp(left, 9, width - w - 9);
        top = clamp(top, 8, height - h - 8);
        const dx = clamp(x, left, left + w) - x;
        const dy = clamp(y, top, top + h) - y;
        const distance = Math.hypot(dx, dy);
        const covered = neighbors.filter(p => p.x > left - 17 && p.x < left + w + 17 &&
          p.y > top - 17 && p.y < top + h + 17).length;
        const overlaps = r => r && left+bounds.left < r.right+4 && left+w+bounds.left > r.left-4 &&
          top+bounds.top < r.bottom+4 && top+h+bounds.top > r.top-4;
        const collisions = obstacles.filter(overlaps).length;
        const blocked = controls && overlaps(controls);
        const keep = stationary && previous.index === index && !blocked &&
          covered <= previous.covered && distance >= 12;
        const score = (blocked ? 4000 : 0) + (distance < 12 ? 2000 : 0)
          + covered * 500 + collisions * 120 + Math.abs(distance - gap)
          - (keep ? 1500 : previous?.index === index ? 24 : 0);
        return { left, top, dx, dy, distance, index, score, overlaps, covered };
      }).reduce((best, next) => next.score < best.score ? next : best);
      placement.current = {x, y, w, h, width, height, index:best.index, covered:best.covered};
      // When there is no clear slot, don't leave half a word beside the
      // window. The dot and its accessible name stay interactive.
      labels.forEach((label,i) => label.classList.toggle('tl-obscured',
        overlay.style.visibility === 'visible' && Boolean(best.overlaps(obstacles[i]))));
      panel.style.transform = `translate(${best.left}px, ${best.top}px)`;
      ring.style.transform = `translate(${x - 8}px, ${y - 8}px)`;
      connector.style.width = `${best.distance}px`;
      connector.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(best.dy, best.dx)}rad)`;
    }

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    }
    position();
    const observer = new ResizeObserver(schedule);
    observer.observe(overlay);
    observer.observe(panel);
    const subscriptions = [worldX, worldY, worldScale].map(value => value.on('change', schedule));
    return () => {
      labels.forEach(label => label.classList.remove('tl-obscured'));
      observer.disconnect();
      cancelAnimationFrame(frame);
      subscriptions.forEach(unsubscribe => unsubscribe());
    };
  }, [item, items, worldX, worldY, worldScale]);

  return (
    <div className="tl-teaser-layer" ref={layer}>
      <span className="tl-teaser-line" aria-hidden="true" />
      <span className="tl-teaser-ring" aria-hidden="true" />
      <article ref={card} className={`tl-teaser${image ? ' tl-teaser--image' : ''}`} dir="rtl" aria-label={item.content.title}>
        {image && <img className="tl-teaser-photo" src={image} alt={photo.caption || ''} />}
        <div className="tl-teaser-heading">
          <h2><VoiceWave text={item.content.title} alternate={item.alternate?.content.title} inline/></h2>
        </div>
        {teaser && <p><VoiceWave inline text={teaser} alternate={alternate}/></p>}
        <div className="tl-teaser-footer" aria-hidden="true"><span>לסיפור המלא…</span></div>
        <button className="tl-teaser-hit" id="tl-teaser-more" type="button" onClick={onExpand}
          aria-label={`לסיפור המלא: ${item.content.title}`} />
      </article>
    </div>
  );
}
