import { createHmac } from 'node:crypto';

// This RPC cannot arm the window, return a sample or enable counting.
export function hookCheck(env) {
  const { GROW_WRITER_KEY:writer, GROW_MATCH_KEY:secret,
    VITE_SUPABASE_URL:url, VITE_SUPABASE_ANON_KEY:apiKey } = env;
  if (env.VERCEL_ENV !== 'production' || !apiKey ||
      !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url ?? '') ||
      ![writer,secret].every(key=>/^[a-f0-9]{64}$/.test(key ?? '')) || writer===secret ||
      Object.keys(env).some(k=>k.startsWith('GROW_') && env[k] &&
        !['GROW_WRITER_KEY','GROW_MATCH_KEY'].includes(k))) return null;
  const rpc = new URL('/rest/v1/rpc/kh_grow_hook_check_v1',url);
  return async (op, facts={}) => {
    const message=JSON.stringify({aud:'kh-hook-check-v1',op,iat:Math.floor(Date.now()/1000),...facts});
    const mac=createHmac('sha256',writer).update(message).digest('hex');
    const response=await fetch(rpc,{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(3500),headers:{apikey:apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({message,mac})});
    if (!response.ok) return 'unavailable';
    return response.json();
  };
}
