/**
 * supabase.mjs
 * Server-side Supabase access shared by the api/ functions.
 */
import { createClient } from '@supabase/supabase-js';

// Service-role client: bypasses row level security, so callers must always
// filter by a user id they have verified.
export function adminClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// The signed-in user behind a request's "Authorization: Bearer <token>", or null.
export async function requestUser(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!token) return null;
  const { data, error } = await adminClient().auth.getUser(token);
  return error ? null : data.user;
}
