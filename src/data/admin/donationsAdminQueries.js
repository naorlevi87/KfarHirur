// src/data/admin/donationsAdminQueries.js
// Admin donor list (fundraising donations from the Grow webhook) — admin role only,
// enforced in the database function.

import { supabase } from '../core/supabaseClient.js';

export async function fetchDonations() {
  const { data, error } = await supabase.rpc('kh_grow_donations_admin');
  if (error) throw new Error(error.message);
  return (data ?? []).map(d => ({ ...d, amount: Number(d.amount) || 0 }));
}
