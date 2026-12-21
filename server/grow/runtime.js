import process from 'node:process';
import { getCache } from '@vercel/functions';
import { createProbe } from './probe.js';

// Optional server-only configuration. No plaintext bearer in the deployment.
// Without a fresh bounded window the public route never reads a request body.
function windowConfig() {
  if (process.env.VERCEL_ENV !== 'production') return null;
  try {
    return {"mode": "synthetic", "from": 1797860973914, "until": 1797861273914, "operatorDigest": "9d61f846259a21a1767281d9fa5832245376c09945dd3090ecfd73b784c57ba5"};
  } catch {
    return null;
  }
}

export const probe = createProbe({
  window: windowConfig(),
  cache: () => getCache({ namespace: 'kh-grow-fixed-v1' }),
});
