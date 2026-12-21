import process from 'node:process';
import { getCache } from '@vercel/functions';
import { createProbe } from './probe.js';

// Optional server-only configuration. No plaintext bearer in the deployment.
// Without a fresh bounded window the public route never reads a request body.
function windowConfig() {
  if (process.env.VERCEL_ENV !== 'production') return null;
  try {
    return JSON.parse(process.env.GROW_DIAGNOSTIC_WINDOW || 'null');
  } catch {
    return null;
  }
}

export const probe = createProbe({
  window: windowConfig(),
  cache: () => getCache({ namespace: 'kh-grow-fixed-v1' }),
});
