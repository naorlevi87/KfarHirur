// Run only in a production build with ingestion off. No public HTTP trigger.
import { checkPageReview } from '../server/grow/inbox.js';
if (process.env.VERCEL_ENV === 'production') {
  if (process.env.VITE_SUPABASE_URL?.replace(/\/$/,'') !== 'https://kqlfvwlzayinngrgafec.supabase.co'
      || !(await checkPageReview(process.env).catch(() => false))) {
    throw new Error('Grow page review preflight failed');
  }
  console.log('Grow page review: synthetic write and rollback checked');
}
