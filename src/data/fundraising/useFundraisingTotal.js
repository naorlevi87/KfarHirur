import { useEffect, useState } from 'react';
import { supabase } from '../core/supabaseClient.js';
import { checkout } from './checkout.js';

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
        const { data, error } = await supabase.rpc('kh_grow_total_v1', {
          expected_checkout: checkout,
        }).abortSignal(current.signal);
        if (!error && Number.isSafeInteger(data) && data >= 0) amount = data;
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
