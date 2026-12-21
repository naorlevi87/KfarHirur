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
      const obstacles = [...overlay.parentElement.querySelectorAll('.tl-node[aria-expanded=false] text:not([visibility=hidden])')].map(el => el.getBoundingClientRect());
      const bounds = overlay.getBoundingClientRect();
      const candidates = [
        [x + gap, y - h + 22], [x - w - gap, y - h + 22],
        [x - w / 2, y - h - gap], [x - w / 2, y + gap],
        [x + gap, y - 22], [x - w - gap, y - 22],
      ];
      if (controls) {
        const clearLeft = controls.right - bounds.left + 10;
        const above = controls.top - bounds.top - h - 10;
        candidates.push([clearLeft, y-h-gap], [clearLeft, y+gap], [x-w/2, above], [clearLeft, y-h/2]);
      }
      const best = candidates.map(([left, top], index) => {
        left = clamp(left, 9, width - w - 9);
        top = clamp(top, 8, height - h - 8);
        const dx = clamp(x, left, left + w) - x;
        const dy = clamp(y, top, top + h) - y;
        const distance = Math.hypot(dx, dy);
        const covered = neighbors.filter(p => p.x > left - 17 && p.x < left + w + 17 &&
          p.y > top - 17 && p.y < top + h + 17).length;
        const overlaps = r => left+bounds.left < r.right+4 && left+w+bounds.left > r.left-4 &&
          top+bounds.top < r.bottom+4 && top+h+bounds.top > r.top-4;
        const collision = obstacles.some(overlaps);
        const blocked = controls && overlaps(controls);
        // Keep nearby dots tappable. Prefer the current side on a tie, even
        // when another label appears or a line wraps during a voice change.
        const score = (blocked ? 4000 : 0) + (distance < 12 ? 2000 : 0)
          + covered * 500 + (collision ? 120 : 0) + Math.abs(distance - gap)
          - (placement.current === index ? 160 : 0);
        return { left, top, dx, dy, distance, index, score };
      }).reduce((best, next) => next.score < best.score ? next : best);
      placement.current = best.index;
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
