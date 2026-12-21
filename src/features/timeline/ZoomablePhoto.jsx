import { useRef } from 'react';

const initialView = { scale: 1, x: 0, y: 0 };

function pinchGeometry(points) {
  const [a, b] = points.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.hypot(b.x - a.x, b.y - a.y),
  };
}

export function ZoomablePhoto({ src, alt, onClose, onSwipe }) {
  const pointers = useRef(new Map());
  const view = useRef(initialView);
  const pinch = useRef(null);
  const gesture = useRef(false);
  const swipeStart = useRef(null);

  function point(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - bounds.left - bounds.width / 2,
      y: event.clientY - bounds.top - bounds.height / 2,
    };
  }

  function applyView(element, scale, x, y) {
    const maxX = element.clientWidth * (scale - 1) / 2;
    const maxY = element.clientHeight * (scale - 1) / 2;
    x = Math.max(-maxX, Math.min(x, maxX));
    y = Math.max(-maxY, Math.min(y, maxY));
    view.current = { scale, x, y };
    element.firstElementChild.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function handleDown(event) {
    if (event.pointerType !== 'touch' || pointers.current.size === 2) return;
    if (!pointers.current.size) {
      gesture.current = false;
      swipeStart.current = view.current.scale === 1 && onSwipe ? point(event) : null;
    }
    pointers.current.set(event.pointerId, point(event));
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointers.current.size === 2) {
      gesture.current = true;
      swipeStart.current = null;
      pinch.current = { ...pinchGeometry(pointers.current), view: view.current };
    }
  }

  function handleMove(event) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = point(event);
    pointers.current.set(event.pointerId, next);
    if (pinch.current) {
      const start = pinch.current;
      const current = pinchGeometry(pointers.current);
      const scale = Math.max(1, Math.min(4, start.view.scale * current.distance / Math.max(1, start.distance)));
      const ratio = scale / start.view.scale;
      applyView(event.currentTarget, scale,
        current.x - (start.x - start.view.x) * ratio,
        current.y - (start.y - start.view.y) * ratio);
    } else if (view.current.scale > 1 && (next.x !== previous.x || next.y !== previous.y)) {
      const { scale, x, y } = view.current;
      gesture.current = true;
      applyView(event.currentTarget, scale, x + next.x - previous.x, y + next.y - previous.y);
    }
  }

  function handleEnd(event) {
    if (!pointers.current.delete(event.pointerId)) return;
    pinch.current = null;
    const start = swipeStart.current;
    swipeStart.current = null;
    if (event.type !== 'pointerup' || !start || gesture.current) return;
    const end = point(event);
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    if (dx > 45 && dx > dy * 1.4) {
      gesture.current = true;
      // RTL gallery: a swipe to the right reveals the next photo.
      onSwipe(end.x > start.x ? 1 : -1);
    }
  }

  return (
    <button className="dana-viewer-image" type="button" aria-label="סגירת צילום"
      onPointerDown={handleDown} onPointerMove={handleMove}
      onPointerUp={handleEnd} onPointerCancel={handleEnd} onLostPointerCapture={handleEnd}
      onClick={event => {
        if (event.detail === 0 || !gesture.current) onClose();
      }}>
      <img src={src} alt={alt} draggable={false} />
    </button>
  );
}
