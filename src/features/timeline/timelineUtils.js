// src/features/timeline/timelineUtils.js
// Shared geometry helpers for timeline label, preview positioning, and pan clamping.
//
// Used by:
//   TimelineNode.jsx    — getOutwardNormal, estimateLabelBox, assignLabelFlips
//   TimelineFeature.jsx — clampPan, getOutwardNormal
//   TimelineCanvas.jsx  — clampPan

import { CANVAS_W, CANVAS_H } from './timelineData.js';

// How much of the viewport (fraction) must remain covered by the canvas when panning.
const PAN_GUARD = 0.7;

/**
 * Clamps a pan position so the canvas always covers at least PAN_GUARD of the viewport.
 * scale is the current worldScale value.
 */
export function clampPan(x, y, scale) {
  const vpW    = window.innerWidth;
  const vpH = document.querySelector('.tl-feature')?.clientHeight ?? window.innerHeight;
  // Permit centering a point near either end, even when the whole world fits on screen.
  const bound = (value,viewport,size) => {
    const guard = Math.min(viewport * PAN_GUARD, size * scale / 2, viewport * .42);
    return Math.min(viewport-guard,Math.max(guard-size*scale,value));
  };
  return {x:bound(x,vpW,CANVAS_W),y:bound(y,vpH,CANVAS_H)};
}

// Approximate geometric center of the bezier path in canvas coords.
// Used to determine which perpendicular side of the tangent faces "outward".
const PATH_CENTER_X = 1300;
const PATH_CENTER_Y = 1000;

// Approximate character width ratio for Hebrew text in the Alef font.
// Used to estimate rendered label width without DOM measurement.
const CHAR_WIDTH_RATIO = 0.58;
const LINE_HEIGHT_RATIO = 1.3;

/**
 * Returns the unit normal vector (nx, ny) perpendicular to the bezier tangent,
 * pointing away from the path interior (outward side).
 *
 * Two perpendiculars exist for any tangent. We pick the one whose dot product
 * with the vector from PATH_CENTER to the node is positive — i.e., pointing away.
 *
 * tx/ty: normalized tangent at the node (from evaluateAtDate).
 * x/y: node world position.
 */
export function getOutwardNormal(x, y, tx, ty) {
  if (Math.abs(tx) < 0.001 && Math.abs(ty) < 0.001) {
    return { nx: 0, ny: 1 }; // degenerate tangent — default to downward
  }

  // Two perpendicular candidates
  const lx = -ty, ly =  tx; // 90° counterclockwise from tangent
  const rx =  ty, ry = -tx; // 90° clockwise from tangent

  // Pick the one pointing away from the path center
  const awayX = x - PATH_CENTER_X;
  const awayY = y - PATH_CENTER_Y;
  const dotL  = lx * awayX + ly * awayY;
  const dotR  = rx * awayX + ry * awayY;

  return dotL >= dotR ? { nx: lx, ny: ly } : { nx: rx, ny: ry };
}

/**
 * Estimates the bounding box of a label string in screen px.
 * All label text is counter-scaled, so screen px = SVG units inside the group.
 * Returns { w, h }.
 */
export function estimateLabelBox(text, fontSize) {
  return {
    w: text.length * fontSize * CHAR_WIDTH_RATIO,
    h: fontSize * LINE_HEIGHT_RATIO,
  };
}

/**
 * Assigns labelFlip values to a list of visible items (sorted by path order).
 * Items whose screen positions are within CLUSTER_DIST px of the previous item
 * get labelFlip=true — their label is placed on the opposite side of the axis,
 * alternating to avoid overlap.
 *
 * Returns a Map<itemId, boolean>.
 */
export function assignLabelFlips(items, scale) {
  // scale is used to convert world coords to screen px for distance comparison
  const CLUSTER_DIST = 80; // screen px — below this, alternate label sides
  const flips = new Map();
  let lastFlip = false;
  let lastSX = -Infinity;
  let lastSY = -Infinity;

  for (const item of items) {
    const sx = item.x * scale;
    const sy = item.y * scale;
    const dist = Math.sqrt((sx - lastSX) ** 2 + (sy - lastSY) ** 2);

    lastFlip = dist < CLUSTER_DIST ? !lastFlip : false;
    flips.set(item.id, lastFlip);
    lastSX = sx;
    lastSY = sy;
  }

  return flips;
}

// Screen-space placement. Keep all points; choose unobstructed text slots first.
// If a label cannot fit, the point remains focusable and available in the nearby list.
export function layoutTimelineLabels(items, scale, config, view) {
  const points = items.map(item => ({item, x:item.x*scale, y:item.y*scale,
    r:config[item.grade]?.nodeR ?? 6.5, size:17}));
  const placed = [];
  if (view?.controls) {
    const { left, right, top, bottom } = view.controls;
    placed.push({left:left-view.x, right:right-view.x, top:top-view.y, bottom:bottom-view.y});
  }
  const result = new Map();
  const intersects = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  for (const point of [...points].sort((a,b)=>(a.item.grade??1)-(b.item.grade??1))) {
    const {item,x,y,r,size}=point;
    const {nx,ny}=getOutwardNormal(item.x,item.y,item.tx,item.ty);
    const preferred=nx>=0?1:-1;
    const width=view?.widths.get(item.id) || Math.max(14,estimateLabelBox(item.content.title??'',size).w*1.12);
    const height=size*1.35;
    let slot=null;
    for (const shift of [0,-16,16,-29,29,-44,44,-60,60]) {
      for (const side of [preferred,-preferred]) {
        const dx=side*(r+6),dy=(side===preferred?ny:-ny)*11+shift;
        const left=x+dx+(side<0?-width:0);
        const rect={left:left-3,right:left+width+3,top:y+dy-height/2-2,bottom:y+dy+height/2+2};
        // Resolve the screen edge and other labels in one pass. Flipping a
        // single label after layout can put it on top of its neighbour.
        if (view && x+view.x>=0 && x+view.x<=view.width &&
            (rect.left+view.x<3 || rect.right+view.x>view.width-3)) continue;
        if (view && y+view.y>=0 && y+view.y<=view.height &&
            (rect.top+view.y<0 || rect.bottom+view.y>view.height)) continue;
        if (placed.some(b=>intersects(rect,b))) continue;
        if(points.some(p=>p!==point && intersects(rect,{left:p.x-p.r-2,right:p.x+p.r+2,top:p.y-p.r-2,bottom:p.y+p.r+2}))) continue;
        slot={side,dy,visible:true};placed.push(rect);break;
      }
      if(slot)break;
    }
    const nearest=Math.min(Infinity,...points.filter(p=>p!==point).map(p=>Math.hypot(x-p.x,y-p.y)));
    result.set(item.id,{...(slot??{side:preferred,dy:0,visible:false}),tapRadius:Math.min(22,Math.max(3,nearest*.48)),near:nearest<18});
  }
  return result;
}

// Keep closely dated moments separately tappable at overview scale. Slide the
// later point along the existing path, returning to its true position on zoom.
export function spaceTimelinePoints(items, scale, spine) {
  const out = [];
  const gap = 25 / scale;
  for (const item of items) {
    const prev = out.at(-1);
    const distance = p => Math.hypot(p.x - prev.x, p.y - prev.y);
    if (!prev || distance(item) >= gap) {
      out.push(item);
      continue;
    }
    let start = 0;
    for (let i=1; i<spine.length; i++) {
      if (distance(spine[i]) < distance(spine[start])) start = i;
    }
    const target = spine.find((p,i) => i > start && distance(p) >= gap);
    if (!target || Math.hypot(target.x-item.x,target.y-item.y) > gap * 1.6) {
      out.push(item);
      continue;
    }
    out.push({...item, x:target.x, y:target.y, tx:target.ny, ty:-target.nx});
  }
  return out;
}
