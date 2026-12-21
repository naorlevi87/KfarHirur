// src/features/timeline/TimelineNode.jsx
// Single timeline node rendered inside a counter-scaled SVG group.
//
// ── Counter-scaling ───────────────────────────────────────────────────────────
// The <g> receives a scale(1/worldScale) transform so the node stays a fixed
// pixel size regardless of zoom. As a result, all offsets inside the group
// are in screen px (not world units).
//
// Label placement is shared by all nodes so that the edge of the screen,
// a neighbour and the camera are considered together, even during a pinch.
import { useId, useLayoutEffect, useRef } from 'react';
import dab1 from '../../assets/art/brush-dab-refined-1.png';
import dab2 from '../../assets/art/brush-dab-refined-2.png';
import dab3 from '../../assets/art/brush-dab-refined-3.png';
import { ITEM_GRADE_CONFIG } from './timelineData.js';

const TAP_R = 22;

const DRAW_DURATION = 1800;
const NODE_DELAY_OFFSET = 150;
const NODE_APPEAR_DUR = 200;

export function TimelineNode({
  item,
  worldScale,
  labelLayout,
  onTap,
  isEntering = false,
  pathProgress = 0,
  selected = false,
}) {
  const { id, x, y, tx = 1, ty = 0, grade = 1, content } = item;
  // All visual properties come from the grade config — no hardcoded tier names.
  const gradeConf = ITEM_GRADE_CONFIG[grade] ?? ITEM_GRADE_CONFIG[1];
  const { nodeR: r, labelSize, minScale } = gradeConf;
  const isSub = minScale > 0; // any non-grade-1 item
  const maskId = useId();
  const variantIndex = Array.from(String(id)).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 3;
  const refinedDab = [dab1, dab2, dab3][variantIndex];
  const tangentAngle = (Math.atan2(ty, tx) * 180) / Math.PI;

  const groupRef = useRef(null);

  useLayoutEffect(() => {
    const el = groupRef.current;
    if (!el) return;

    if (!isEntering) {
      // Ensure fully visible and interactive
      el.setAttribute('opacity', '1');
      el.style.transition = 'none';
      return;
    }

    // Hide via SVG attribute — CSS opacity on <g> blocks pointer-events in SVG
    el.setAttribute('opacity', '0');
    el.style.transition = 'none';

    const delay = pathProgress * DRAW_DURATION + NODE_DELAY_OFFSET;

    const timer = setTimeout(() => {
      el.style.transition = `opacity ${NODE_APPEAR_DUR}ms cubic-bezier(0, 0, 0.2, 1)`;
      el.setAttribute('opacity', '1');
    }, delay);

    return () => clearTimeout(timer);
  }, [isEntering, pathProgress, x, y]);

  useLayoutEffect(() => {
    function update(s) {
      if (!groupRef.current) return;

      // Apply counter-scale so node stays fixed size on screen
      const inv = 1 / s;
      groupRef.current.setAttribute(
        'transform',
        `translate(${x} ${y}) scale(${inv}) translate(${-x} ${-y})`,
      );
    }
    update(worldScale.get());
    return worldScale.on('change', update);
  }, [x, y, worldScale]);

  function handleClick(e) {
    e.stopPropagation();
    onTap(item, e.type === 'keydown');
  }

  // Stop pointerdown from bubbling to TimelineCanvas, which calls setPointerCapture
  // on the container. Pointer capture redirects the synthesized click away from this <g>.
  function handlePointerDown(e) {
    e.stopPropagation();
  }

  return (
    <g
      ref={groupRef}
      className={`tl-node tl-node--${isSub ? 'sub' : 'main'}`}
      data-id={id}
      role="button"
      aria-expanded={selected}
      tabIndex={0}
      aria-label={content.title}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick(e);
        }
      }}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      style={{ cursor: 'pointer' }}
    >
      {/* Invisible tap target — larger than the visual circle for easy touch */}
      <circle cx={x} cy={y} r={labelLayout?.tapRadius ?? TAP_R} fill="transparent" />

      <circle
        className="tl-node-focus-ring"
        cx={x}
        cy={y}
        r={r + 4}
        fill="none"
        strokeWidth="1.5"
        pointerEvents="none"
        aria-hidden="true"
      />

      <g className="tl-node-point tl-node-dab tl-node-dab-refined" pointerEvents="none">
        <g transform={`translate(${x} ${y}) rotate(${tangentAngle})`}>
          <defs>
            <mask
              id={maskId}
              maskUnits="userSpaceOnUse"
              x={-r * 1.4}
              y={-r * 1.3}
              width={r * 2.8}
              height={r * 2.6}
              style={{ maskType: 'alpha' }}
            >
              <image
                href={refinedDab}
                x={-r * 1.13}
                y={-r * 0.98}
                width={r * 2.26}
                height={r * 1.96}
                preserveAspectRatio="none"
              />
            </mask>
            <radialGradient id={maskId + '-pigment'} cx="48%" cy="44%" r="67%">
              <stop offset="0%" stopColor="var(--node-dab-pigment)" />
              <stop offset="100%" stopColor="var(--road)" />
            </radialGradient>
          </defs>
          <rect
            x={-r * 1.13}
            y={-r * 0.98}
            width={r * 2.26}
            height={r * 1.96}
            fill={`url(#${maskId}-pigment)`}
            mask={`url(#${maskId})`}
          />
        </g>
      </g>
      {/*
          Initial positions are placeholders — the map sets the real positions
          on first render and on every worldScale change.
        */}
      <text
        className="tl-node-title"
        x={x}
        y={y}
        fill="var(--text-secondary)"
        fillOpacity={0.88}
        fontSize={labelSize}
        fontWeight={700}
        fontFamily="Alef, sans-serif"
        dominantBaseline="middle"
      >
        {content.title}
      </text>
    </g>
  );
}
