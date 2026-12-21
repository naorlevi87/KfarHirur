// src/data/fundraising/useFundraisingTotal.js
// Live fundraising total in shekels, summed in the DB from Grow webhook donations
// (see api/grow/after-transaction.js). Refreshes every minute while visible.

import { useEffect, useState } from 'react';
import { supabase } from '../core/supabaseClient.js';

export function useFundraisingTotal() {
  const [total, setTotal] = useState(null);
  useEffect(() => {
    let controller;
    let timer;
    async function update() {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden) return;
      const current = new AbortController();
      controller = current;
      let amount = null;
      try {
        const { data, error } = await supabase.rpc('kh_grow_donation_total')
          .abortSignal(current.signal);
        const value = typeof data === 'string' && data.trim() ? Number(data) : data;
        if (!error && Number.isFinite(value) && value >= 0) amount = value;
      } catch {
        // A failed request must never turn into a published zero.
      }
      if (current.signal.aborted) return;
      setTotal(amount);
      timer = setTimeout(update, 60000);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      clearTimeout(timer);
      controller?.abort();
    };
  }, []);
  return total;
}
