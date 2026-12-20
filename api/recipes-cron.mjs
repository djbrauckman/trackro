/**
 * GET /api/recipes-cron: run by Vercel Cron once a day (see vercel.json).
 * Generates and emails a list for every user who picked today.
 */
import { adminClient, fulfilList, isAllowed, missingConfig } from '../lib/recipes.mjs';

export const config = { maxDuration: 300 };

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 });
  }
  const missing = missingConfig();
  if (missing.length) {
    console.error('Missing environment variables:', missing.join(', '));
    return new Response('Not configured', { status: 503 });
  }

  // The job runs at 13:00 UTC, when it's the same calendar day across the US.
  const now = new Date();
  const db = adminClient();
  const { data: due, error } = await db.from('recipe_settings').select('*')
    .contains('schedule_days', [now.getUTCDay()]);
  if (error) {
    console.error('Could not load schedules:', error.message);
    return new Response('Database error', { status: 500 });
  }

  const results = await Promise.all(due.map(async (settings) => {
    const { data, error: userError } = await db.auth.admin.getUserById(settings.user_id);
    if (userError || !isAllowed(data.user?.email)) return 'skipped';

    // The unique (user_id, scheduled_for) key rejects a duplicate run.
    const { data: list, error: insertError } = await db.from('recipe_lists')
      .insert({ user_id: settings.user_id, scheduled_for: now.toISOString().slice(0, 10) })
      .select('id').single();
    if (insertError) {
      if (insertError.code !== '23505') console.error('Could not start a scheduled list:', insertError.message);
      return 'skipped';
    }
    return fulfilList(db, list.id, data.user, settings, true);
  }));

  return Response.json({ results });
}
