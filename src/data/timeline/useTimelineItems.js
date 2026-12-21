// src/data/timeline/useTimelineItems.js
// React hook: fetches timeline items from Supabase, attaches geometry, resolves for current mode.
// Returns { items, loading, error } — items are fully resolved, ready to render.

import { useEffect, useMemo, useState } from 'react';
import { useAppContext } from '../../app/appState/useAppContext.js';
import { evaluateAtDate } from '../../features/timeline/timelinePath.js';
import { fetchTimelineItems } from './timelineQueries.js';
import { resolveTimelineItem } from './resolveTimelineItem.js';

// Module-level cache — survives remounts within the same session.
let cachedRaw = null;
let cacheError = null;

export function useTimelineItems(slug) {
  const { mode } = useAppContext();
  const [rawItems, setRawItems] = useState(() => cachedRaw ?? []);
  const [loading,  setLoading]  = useState(cachedRaw === null);
  const [error,    setError]    = useState(cacheError);

  useEffect(() => {
    if (cachedRaw !== null) return; // already cached — skip fetch
    let cancelled = false;
    fetchTimelineItems()
      .then(data => {
        if (!cancelled) {
          cachedRaw = data;
          setRawItems(data);
          setLoading(false);
        }
      })
      .catch(err => {
        if (!cancelled) {
          cacheError = err;
          setError(err);
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, []);

  // Re-resolve when mode changes (visibility + naor/shay content).
  const items = useMemo(() => rawItems
    .map(raw => {
      const geometry = evaluateAtDate(raw.date);
      const item = resolveTimelineItem(raw, mode, geometry);
      if (!item) return null;
      // Only pair published faces that pass the same item and block visibility rules.
      const alternate = resolveTimelineItem(raw, mode === 'shay' ? 'naor' : 'shay', geometry);
      return { ...item, alternate };
    })
    .filter(Boolean), [rawItems, mode]); // resolveTimelineItem returns null for visibility-filtered items

  const visibility = slug && rawItems.find(item => item.slug === slug)?.visibility;
  const linkedMode = visibility === 'naor_only' ? 'naor' : visibility === 'shay_only' ? 'shay' : null;
  return { items, loading, error, linkedMode };
}
