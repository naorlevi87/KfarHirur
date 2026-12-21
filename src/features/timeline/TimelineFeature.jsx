// src/features/timeline/TimelineFeature.jsx
// Root timeline component. Owns pan/zoom state and orchestrates canvas + preview.
// Zoom is continuous — items filter by ITEM_GRADE_CONFIG[item.grade].minScale vs currentScale.
// Teasers stay beside their node as the user pans or zooms.

import { useEffect, useMemo, useState, useLayoutEffect, useRef, useCallback } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { useNavigate, useLocation, useOutletContext } from 'react-router-dom';
import { useAppContext } from '../../app/appState/useAppContext.js';
import {
  ZOOM_MIN, ZOOM_MAX, ZOOM_STEP,
  PATH_BBOX,
  ITEM_GRADE_CONFIG,
} from './timelineData.js';

import { resolveTimelineUIContent } from './resolveTimelineUIContent.js';
import { sampleSpine } from './timelinePath.js';
import { clampPan, layoutTimelineLabels, spaceTimelinePoints } from './timelineUtils.js';

import { useTimelineItems } from '../../data/timeline/useTimelineItems.js';
import { TimelineCanvas } from './TimelineCanvas.jsx';
import { TimelineRoad } from './TimelineRoad.jsx';
import { TimelineNode } from './TimelineNode.jsx';
import { TimelineTeaser } from './TimelineTeaser.jsx';
import { TimelinePreview } from './TimelinePreview.jsx';
import './TimelineFeature.css';

const spine = sampleSpine(1200);
const SPRING        = { type: 'spring', stiffness: 200, damping: 30 };
const PATH_PADDING  = 0.19; // fraction of viewport to leave as breathing room around path

// Fit the path bounding box into the viewport with padding.
// Returns { scale, x, y } — the scale and pan that show the full path.
function fitPathView(vpW, vpH) {
  const pathW = PATH_BBOX.maxX - PATH_BBOX.minX;
  const pathH = PATH_BBOX.maxY - PATH_BBOX.minY;
  const scale = Math.min(
    ZOOM_MAX,
    Math.max(ZOOM_MIN, Math.min(
      vpW * (1 - PATH_PADDING) / pathW,
      vpH * (1 - PATH_PADDING) / pathH,
    ))
  );
  // Center the path bbox in the viewport
  const x = (vpW - pathW * scale) / 2 - PATH_BBOX.minX * scale;
  const y = (vpH - pathH * scale) / 2 - PATH_BBOX.minY * scale;
  return { scale, x, y };
}

export function TimelineFeature({ initialSlug = null }) {
  const { pauseArt } = useOutletContext();
  const { locale, mode, setMode } = useAppContext();
  const ui = resolveTimelineUIContent(locale);
  const navigate  = useNavigate();
  const { state: locationState } = useLocation();
  const { items, loading, error, linkedMode } = useTimelineItems(initialSlug);
  const openedSlug = useRef(null);

  const worldX     = useMotionValue(0);
  const worldY     = useMotionValue(0);
  const worldScale = useMotionValue(ZOOM_MIN);

  // currentScale drives visible-item filter — updated when worldScale changes
  const [currentScale, setCurrentScale] = useState(ZOOM_MIN);
  const [selection, setPreviewId] = useState(null);
  const expandedItem = initialSlug ? items.find(i => i.slug === initialSlug) : null;
  const expanded = Boolean(expandedItem);
  const previewId = expandedItem?.id ?? selection;
  const returnFocus = useRef(null);
  // The map stays mounted while the location changes. Keep camera and reader independent.
  const [opening, setOpening] = useState(null);
  const mapRef = useRef(null);
  const anchorItem = items.find(i => i.slug === initialSlug) ?? items[0];
  const anchorRef = useRef(anchorItem);
  useLayoutEffect(() => { anchorRef.current = anchorItem; }, [anchorItem]);
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    function fit() {
      const {scale,x,y} = fitPathView(map.clientWidth, map.clientHeight);
      worldScale.set(scale);
      worldX.set(x);
      worldY.set(y);
      setCurrentScale(scale);
    }
    fit();
    let width = map.clientWidth, height = map.clientHeight;
    const observer = new ResizeObserver(() => {
      const dw = map.clientWidth - width, dh = map.clientHeight - height;
      if (!dw && !dh) return;
      const anchor = anchorRef.current;
      if (!anchor) return;
      const adjust = (offset, size, delta, coordinate) => {
        const value = offset.get() + delta / 2;
        const point = coordinate * worldScale.get() + value;
        const oldPoint = point - delta / 2;
        if (oldPoint < 0 || oldPoint > size - delta) return value;
        // Keep the anchor at its relative position across orientation changes.
        return value + oldPoint * size / (size-delta) - point;
      };
      worldX.set(adjust(worldX,map.clientWidth,dw,anchor.x));
      worldY.set(adjust(worldY,map.clientHeight,dh,anchor.y));
      width = map.clientWidth;
      height = map.clientHeight;
    });
    observer.observe(map);
    return () => observer.disconnect();
  }, [worldX,worldY,worldScale,loading,error]);

  const focusNode = () => mapRef.current?.querySelector('.tl-node[aria-expanded=true]')?.focus({preventScroll:true});
  useLayoutEffect(() => {
    if (loading || error) return;
    // Follow a shared link even if the randomly chosen initial voice lacks this moment.
    // An explicit voice switch inside the reader must still return to the map.
    if (initialSlug && !expanded) {
      if (linkedMode && linkedMode !== mode && openedSlug.current !== initialSlug) {
        setMode(linkedMode);
        return;
      }
      navigate('/timeline', {replace:true});
    }
    openedSlug.current = initialSlug;
    if (!initialSlug && returnFocus.current) {
      returnFocus.current.focus({preventScroll:true});
      returnFocus.current = null;
    }
  }, [initialSlug, loading, error, expanded, navigate, linkedMode, mode, setMode]);

  // Subscribe to worldScale but only re-render when scale crosses a visibility threshold.
  // Prevents 60fps React re-renders during animated zoom.
  // Thresholds are derived from ITEM_GRADE_CONFIG so they stay in sync automatically.
  useEffect(() => {
    const THRESHOLDS = ITEM_GRADE_CONFIG.slice(1).map(c => c.minScale);
    let lastScale = worldScale.get();

    function crossed(prev, next) {
      return THRESHOLDS.some(t => (prev < t) !== (next < t));
    }

    return worldScale.on('change', s => {
      if (crossed(lastScale, s) || Math.abs(Math.log(s / lastScale)) > .07) {
        lastScale = s;
        setCurrentScale(s);
      }
    });
  }, [worldScale]);

  // ── Zoom handler ────────────────────────────────────────────────────────────
  const handleZoom = useCallback((newScale, originX, originY) => {
    const currentS = worldScale.get();
    const curX     = worldX.get();
    const curY     = worldY.get();

    const worldPtX = (originX - curX) / currentS;
    const worldPtY = (originY - curY) / currentS;

    const { x: newX, y: newY } = clampPan(
      originX - worldPtX * newScale,
      originY - worldPtY * newScale,
      newScale,
    );

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      worldScale.set(newScale);worldX.set(newX);worldY.set(newY);
      return;
    }
    animate(worldScale, newScale, SPRING);
    animate(worldX,     newX,     SPRING);
    animate(worldY,     newY,     SPRING);
  }, [worldX, worldY, worldScale]);

  function zoomBy(factor) {
    const selected = items.find(i => i.id === previewId) ?? (items.length === 1 ? items[0] : null);
    const map = mapRef.current;
    const scale = worldScale.get();
    const x = selected ? worldX.get() + scale * selected.x : map.clientWidth / 2;
    const y = selected ? worldY.get() + scale * selected.y : map.clientHeight / 2;
    handleZoom(Math.max(ZOOM_MIN,Math.min(ZOOM_MAX, scale * factor)), x, y);
  }

  function resetMap() {
    const map = mapRef.current;
    const {x,y,scale} = fitPathView(map.clientWidth,map.clientHeight);
    worldX.jump(x);worldY.jump(y);worldScale.jump(scale);setCurrentScale(scale);
    setPreviewId(null);
  }

  function handleNodeTap(item, keyboard = false) {
    worldScale.stop(); worldX.stop(); worldY.stop();
    setPreviewId(item.id);
    if (keyboard) requestAnimationFrame(() => document.getElementById('tl-teaser-more')?.focus());
  }

  function handleExpand() {
    if (!previewItem) return;
    returnFocus.current = mapRef.current.querySelector('.tl-node[aria-expanded=true]');
    setPreviewId(null);
    setOpening(document.querySelector('.tl-teaser')?.getBoundingClientRect());
    navigate(`/timeline/${previewItem.slug}`, { state: {...locationState, fromMap:true} });
  }

  function handleClose() {
    if (expanded) {
      if (locationState?.fromMap) navigate(-1);
      else navigate('/timeline', {replace:true});
    } else {
      setPreviewId(null);
      focusNode();
    }
  }

  useEffect(() => {
    if (!previewId || expanded) return;
    function closeOnOutsideClick(event) {
      if (!event.target.closest('.tl-teaser, .tl-node, .tl-nearby, .tl-zoom-btns, .cs-toggle')) setPreviewId(null);
    }
    function onEscape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      focusNode();
      setPreviewId(null);
    }
    document.addEventListener('click', closeOnOutsideClick, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('click', closeOnOutsideClick, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [previewId, expanded]);

  const visibleItems = useMemo(() => spaceTimelinePoints(items.filter(item => {
    const conf = ITEM_GRADE_CONFIG[item.grade ?? 1] ?? ITEM_GRADE_CONFIG[1];
    return conf.minScale <= currentScale;
  }), currentScale, spine), [items, currentScale]);
  const layouts = layoutTimelineLabels(visibleItems, currentScale, ITEM_GRADE_CONFIG);
  // Measure Alef after it loads. Update SVG attributes in camera coordinates
  // without a React render or another text measurement on every pan frame.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map || !visibleItems.length) return;
    const labels = [...map.querySelectorAll('.tl-node-title')];
    const widths = new Map();
    const view = { widths, width:map.clientWidth, height:map.clientHeight };
    let active = true;
    function place() {
      view.x = worldX.get();
      view.y = worldY.get();
      const slots = layoutTimelineLabels(visibleItems, worldScale.get(), ITEM_GRADE_CONFIG, view);
      labels.forEach((label, index) => {
        const item = visibleItems[index];
        const slot = slots.get(item.id);
        const r = ITEM_GRADE_CONFIG[item.grade].nodeR;
        label.setAttribute('visibility', slot.visible ? 'visible' : 'hidden');
        label.setAttribute('x', item.x + slot.side*(r+6));
        label.setAttribute('y', item.y + slot.dy);
        label.setAttribute('text-anchor',slot.side>0?'end':'start');
      });
    }
    function measure() {
      if (!active) return;
      view.width=map.clientWidth;
      view.height=map.clientHeight;
      const controls = map.querySelector('.tl-zoom-btns');
      view.controls = controls && {
        left:controls.offsetLeft, top:controls.offsetTop,
        right:controls.offsetLeft+controls.offsetWidth, bottom:controls.offsetTop+controls.offsetHeight,
      };
      labels.forEach((label,i) => widths.set(visibleItems[i].id,label.getComputedTextLength()));
      place();
    }
    measure();
    document.fonts.ready.then(measure);
    const resize = new ResizeObserver(measure);
    resize.observe(map);
    const stops = [worldX,worldY,worldScale].map(value => value.on('change',place));
    return () => { active=false; resize.disconnect(); stops.forEach(stop => stop()); };
  }, [visibleItems,worldX,worldY,worldScale,expanded]);
  const crowded = visibleItems.filter(item => {const l=layouts.get(item.id); return l.near || !l.visible;});
  const previewItem = expandedItem ?? visibleItems.find(i => i.id === previewId);

  if (loading) return <div className="tl-feature tl-feature--loading" data-mode={mode} />;
  if (error)   return <div className="tl-feature tl-feature--error" data-mode={mode}>
    <p role="alert">לא הצלחנו לטעון את ציר הזמן. <button onClick={() => window.location.reload()}>לנסות שוב</button></p>
  </div>;

  return (
    <div ref={mapRef} className="tl-feature" data-mode={mode}>
      {!expanded && <h1 className="map-heading">ציר הזמן</h1>}
      <TimelineCanvas inactive={expanded}
        worldX={worldX}
        worldY={worldY}
        worldScale={worldScale}
        onZoom={handleZoom}
      >
        <TimelineRoad worldScale={worldScale} paused={pauseArt} />
        {visibleItems.map(item => (
          <TimelineNode
            key={item.id}
            item={item}
            worldScale={worldScale}
            labelLayout={layouts.get(item.id)}
            onTap={handleNodeTap}
            selected={previewId === item.id}
          />
        ))}
      </TimelineCanvas>

      {previewItem && !expanded && (
        <TimelineTeaser key={previewItem.id} item={previewItem} items={visibleItems} worldX={worldX} worldY={worldY}
          worldScale={worldScale} onExpand={handleExpand} />
      )}
        {previewItem && expanded && (
          <TimelinePreview
            key={previewItem.id}
            item={previewItem}
            origin={opening}
            onClose={handleClose}
            ui={ui.preview}
          />
        )}

      {!expanded && crowded.length > 0 && <details className="tl-nearby" data-art-ignore><summary>רגעים קרובים · {crowded.length}</summary><div>{crowded.map(item=><button key={item.id} onClick={e=>{e.currentTarget.closest('details').open=false;handleNodeTap(item);}}>{item.content.title}</button>)}</div></details>}
      {!expanded && (
        <div className="tl-zoom-btns" aria-label="פקדי זום">
          <button
            className="tl-zoom-btn"
            onClick={() => zoomBy(ZOOM_STEP)}
            aria-label={ui.zoomIn}
            disabled={currentScale >= ZOOM_MAX}
          >+</button>
          <button
            className="tl-zoom-btn"
            onClick={() => zoomBy(1/ZOOM_STEP)}
            aria-label={ui.zoomOut}
            disabled={currentScale <= ZOOM_MIN}
          >−</button>
          <button className="tl-zoom-btn" type="button" aria-label="חזרה למבט המלא" onClick={resetMap}>↺</button>
        </div>
      )}

      <div className="tl-hint" aria-hidden="true">
        {ui.hint}
      </div>
    </div>
  );
}
