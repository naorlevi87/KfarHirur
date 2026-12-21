// src/features/timeline/TimelineCanvas.jsx
// Pannable world container. Handles pointer drag, wheel zoom, and pinch zoom.
// Pinch zoom: direct .set() on MotionValues — no spring, tracks fingers frame-by-frame.
// Wheel zoom: calls onZoom(newScale, originX, originY) — parent animates with spring.
// Pan is clamped so the canvas never fully leaves the viewport.

import { useRef, useCallback, useEffect } from 'react';
import { motion } from 'motion/react';
import { CANVAS_W, CANVAS_H, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP } from './timelineData.js';
import { clampPan } from './timelineUtils.js';
import { TimelineBrushOverlay } from './TimelineBrushOverlay.jsx';

export function TimelineCanvas({ worldX, worldY, worldScale, children, inactive, onBgClick, onZoom }) {
  const containerRef = useRef(null);
  const pinchRef     = useRef(null); // { dist, scale, wx, wy, originX, originY }
  const pointerDrag  = useRef(null); // { px, py, wx, wy }
  const touchPan     = useRef(null); // { px, py, wx, wy }

  // ── Pointer drag (mouse + stylus) ──────────────────────────────────────────
  function handlePointerDown(e) {
    if (e.button !== 0) return;
    if (e.pointerType === 'touch') return; // touch events handle pan/pinch
    pointerDrag.current = {
      px: e.clientX, py: e.clientY,
      wx: worldX.get(), wy: worldY.get(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e) {
    if (!pointerDrag.current) return;
    const { x, y } = clampPan(
      pointerDrag.current.wx + (e.clientX - pointerDrag.current.px),
      pointerDrag.current.wy + (e.clientY - pointerDrag.current.py),
      worldScale.get(),
    );
    worldX.set(x);
    worldY.set(y);
  }

  function handlePointerUp() {
    pointerDrag.current = null;
  }

  // ── Wheel zoom ─────────────────────────────────────────────────────────────
  // Non-passive so preventDefault() suppresses page scroll.
  const handleWheel = useCallback((e) => {
    e.preventDefault();
    const delta    = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    const newScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, worldScale.get() * delta));
    const bounds = containerRef.current.getBoundingClientRect();
    onZoom(newScale, e.clientX - bounds.left, e.clientY - bounds.top);
  }, [worldScale, onZoom]);

  // ── Touch: single-finger pan + two-finger pinch ────────────────────────────
  // touchmove registered non-passive to allow preventDefault on pinch.
  const handleTouchStart = useCallback((e) => {
    worldX.stop();
    worldY.stop();
    worldScale.stop();
    const bounds = containerRef.current.getBoundingClientRect();
    if (e.touches.length === 2) {
      touchPan.current = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const originX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - bounds.left;
      const originY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - bounds.top;
      // Snapshot the full state at pinch start — all frame calculations are relative to this.
      pinchRef.current = {
        dist:    Math.max(1, Math.hypot(dx, dy)),
        scale:   worldScale.get(),
        wx:      worldX.get(),
        wy:      worldY.get(),
        originX,
        originY,
      };
    } else if (e.touches.length === 1) {
      pinchRef.current = null;
      touchPan.current = {
        px: e.touches[0].clientX, py: e.touches[0].clientY,
        wx: worldX.get(), wy: worldY.get(),
      };
    }
  }, [worldX, worldY, worldScale]);

  const handleTouchMove = useCallback((e) => {
    if (e.touches.length === 2 && pinchRef.current) {
      e.preventDefault();
      const dx      = e.touches[0].clientX - e.touches[1].clientX;
      const dy      = e.touches[0].clientY - e.touches[1].clientY;
      const newDist = Math.sqrt(dx * dx + dy * dy);

      const { dist: initDist, scale: initScale, wx: initWx, wy: initWy, originX: initOriginX, originY: initOriginY } = pinchRef.current;
      const newScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, initScale * (newDist / initDist)));

      // Current midpoint — fingers may have translated as well as scaled.
      const bounds = containerRef.current.getBoundingClientRect();
      const newOriginX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - bounds.left;
      const newOriginY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - bounds.top;

      // World point that was under the initial pinch center — stays fixed.
      const worldPtX = (initOriginX - initWx) / initScale;
      const worldPtY = (initOriginY - initWy) / initScale;

      // Pan so that world point stays under the new midpoint, and translate by finger movement.
      const { x, y } = clampPan(
        newOriginX - worldPtX * newScale,
        newOriginY - worldPtY * newScale,
        newScale,
      );

      // Direct set — no spring — pinch must track fingers instantly.
      worldScale.set(newScale);
      worldX.set(x);
      worldY.set(y);
    } else if (e.touches.length === 1 && touchPan.current) {
      const s = worldScale.get();
      // At zoom-out (s<1) keep 1:1 feel; at zoom-in (s>1) scale up so content keeps up with finger.
      const speed = 1;
      const { x, y } = clampPan(
        touchPan.current.wx + (e.touches[0].clientX - touchPan.current.px) * speed,
        touchPan.current.wy + (e.touches[0].clientY - touchPan.current.py) * speed,
        s,
      );
      worldX.set(x);
      worldY.set(y);
    }
  }, [worldX, worldY, worldScale]);

  const handleTouchEnd = useCallback((e) => {
    // Rebase onto the remaining finger instead of dropping the rest of the drag.
    if (e.touches.length) return handleTouchStart(e);
    pinchRef.current = null;
    touchPan.current = null;
  }, [handleTouchStart]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener('wheel',      handleWheel,      { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true  });
    el.addEventListener('touchmove',  handleTouchMove,  { passive: false });
    el.addEventListener('touchend',   handleTouchEnd,   { passive: true  });
    el.addEventListener('touchcancel', handleTouchEnd);
    return () => {
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('wheel',      handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove',  handleTouchMove);
      el.removeEventListener('touchend',   handleTouchEnd);
    };
  }, [handleWheel, handleTouchStart, handleTouchMove, handleTouchEnd]);

  return (
    <div
      ref={containerRef}
      inert={inactive}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >

      <TimelineBrushOverlay worldX={worldX} worldY={worldY} worldScale={worldScale} />
      <motion.div
        className="tl-canvas"
        style={{
          x: worldX,
          y: worldY,
          scale: worldScale,
          transformOrigin: '0 0',
          width: CANVAS_W,
          height: CANVAS_H,
          position: 'absolute',
          top: 0,
          left: 0,
        }}
      >
        <svg role="group" aria-label="רגעים בציר הזמן"
          width={CANVAS_W}
          height={CANVAS_H}
          viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
          style={{ display: 'block', overflow: 'visible' }}
        >
          <defs>
            <filter id="tl-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="6" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <pattern id="tl-dots" x="0" y="0" width="60" height="60" patternUnits="userSpaceOnUse">
              <circle cx="30" cy="30" r="0.8" fill="var(--road)" opacity="0.05" />
            </pattern>
          </defs>
          {/* Background rect owns the bg-click — nodes use stopPropagation to prevent it */}
          <rect width={CANVAS_W} height={CANVAS_H} fill="url(#tl-dots)" onClick={onBgClick} />
          {children}
        </svg>
      </motion.div>
    </div>
  );
}
