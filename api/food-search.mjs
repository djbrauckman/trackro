/**
 * GET /api/food-search?q=...: USDA food search for signed-in users. Runs on the
 * server so the FoodData Central key stays out of the browser.
 */
import { requestUser } from '../lib/supabase.mjs';
import { searchFoods, UsdaError } from '../lib/usda.mjs';

export async function GET(request) {
  const fail = (status, error) => Response.json({ error }, { status });

  if (!process.env.FDC_API_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return fail(503, "Food search isn't set up on the server yet.");
  }
  if (!await requestUser(request)) return fail(401, 'Sign in again.');

  const query = (new URL(request.url).searchParams.get('q') || '').trim();
  if (query.length < 2 || query.length > 100) return fail(400, 'Enter a food name to search for.');

  try {
    return Response.json({ results: await searchFoods(query) });
  } catch (err) {
    console.error('Food search failed:', err.message);
    if (err instanceof UsdaError && err.status === 429) return fail(503, 'Food search is busy. Try again in a few minutes.');
    return fail(502, "Couldn't reach the USDA food database. Try again.");
  }
}
