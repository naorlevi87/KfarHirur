import process from "node:process";
import { getCache } from '@vercel/functions';
import { diagnostic } from '../../server/grow/window.js';
import { createProbe } from '../../server/grow/probe.js';

export const config = { api: { bodyParser: false }, maxDuration: 10 };
export default createProbe({
  window: process.env.VERCEL_ENV === 'production' ? diagnostic : null,
  cache: () => getCache({namespace:'kh-grow-diag'}),
});
