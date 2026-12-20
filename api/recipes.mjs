/**
 * POST /api/recipes: generate a list now for the signed-in user.
 * Replies straight away with the list's id and keeps working in the
 * background, because generation can outlast a phone browser's request limit.
 * The page polls recipe_lists for the result.
 */
import { waitUntil } from '@vercel/functions';
import { adminClient, fulfilList, isAllowed, missingConfig } from '../lib/recipes.mjs';

const DAILY_LIMIT = 10;

export const config = { maxDuration: 300 };

export async function POST(request) {
  const fail = (status, error) => Response.json({ error }, { status });

  const missing = missingConfig();
  if (missing.length) {
    console.error('Missing environment variables:', missing.join(', '));
    return fail(503, "Recipes aren't set up on the server yet.");
  }

  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!token) return fail(401, 'Sign in again.');

  const db = adminClient();
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return fail(401, 'Sign in again.');
  const { user } = auth;
  if (!isAllowed(user.email)) return fail(403, "Your account isn't enabled for recipes.");

  const body = await request.json().catch(() => ({}));

  const { data: settings, error: settingsError } = await db.from('recipe_settings')
    .select('*').eq('user_id', user.id).maybeSingle();
  if (settingsError) return fail(500, "Couldn't load your recipe settings.");
  if (!settings) return fail(400, 'Save your recipe settings first.');

  // Insert before counting, so simultaneous requests can't slip past the limit.
  const { data: list, error: insertError } = await db.from('recipe_lists')
    .insert({ user_id: user.id }).select('id').single();
  if (insertError) return fail(500, "Couldn't start a new list.");

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db.from('recipe_lists')
    .select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  if (countError || count > DAILY_LIMIT) {
    await db.from('recipe_lists').delete().eq('id', list.id);
    return countError
      ? fail(500, "Couldn't start a new list.")
      : fail(429, `You've reached the limit of ${DAILY_LIMIT} lists in 24 hours.`);
  }

  waitUntil(fulfilList(db, list.id, user, settings, body?.email === true));
  return Response.json({ id: list.id }, { status: 202 });
}
