/**
 * recipes.mjs
 * Server-side recipe generation and email, shared by api/recipes.mjs (on
 * demand) and api/recipes-cron.mjs (scheduled). Secrets come from environment
 * variables; see the README section on recipes.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { z } from 'zod';

const MODEL = 'claude-opus-5-5';
const GENERATION_TIMEOUT_MS = 240_000; // leaves time to save and email within Vercel's 300s limit
const MAX_EXTRA_EMAILS = 5;

const RecipeList = z.object({
  recipes: z.array(z.object({
    title: z.string(),
    summary: z.string().describe('One sentence on what the dish is'),
    servings: z.number(),
    total_minutes: z.number().describe('Prep plus cooking time'),
    calories: z.number().describe('Estimate per serving'),
    protein_g: z.number().describe('Estimate per serving'),
    carbs_g: z.number().describe('Estimate per serving'),
    fat_g: z.number().describe('Estimate per serving'),
    ingredients: z.array(z.string()).describe('Each with its quantity'),
    steps: z.array(z.string()),
    swaps: z.array(z.string()).describe('Substitutions made for a restriction, e.g. "Tamari instead of soy sauce (wheat)". Empty if none.'),
  })),
});

const SYSTEM_PROMPT = `You plan home-cooked recipes for one household, based on the preferences in the user's message.

Restrictions are allergies. They outrank every other preference, including the household's own notes. No ingredient in any recipe may contain a restricted item, including hidden sources such as sauces, stocks, breading and garnishes. Where a common packaged ingredient often contains one, name a version that does not.

The chosen proteins are the pool to draw from, not a list that must all be used. Vary cuisines, proteins and cooking methods across the list unless the notes ask for something narrower. Recipes should suit a home cook with a normal grocery store. Estimate nutrition per serving realistically from the quantities you list.`;

// Service-role client: bypasses row level security, so callers must always
// filter by a user id they have verified.
export function adminClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function missingConfig() {
  return ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY', 'RECIPE_ALLOWED_EMAILS']
    .filter((key) => !process.env[key]);
}

// Generating costs money and sends mail from the owner's account, so having a
// Trackro login isn't enough.
export function isAllowed(email) {
  const allowed = (process.env.RECIPE_ALLOWED_EMAILS || '').toLowerCase().split(',').map((e) => e.trim());
  return !!email && allowed.includes(email.toLowerCase());
}

export function buildPrompt(settings, recentTitles) {
  const list = (items, fallback) => (items?.length ? items.join(', ') : fallback);
  const mode = settings.restriction_mode === 'alternatives'
    ? 'Dishes that traditionally contain a restricted item are welcome if you replace it with a safe alternative. Write the alternative into the ingredients and steps, and list it under swaps.'
    : 'Leave out dishes that traditionally contain a restricted item, rather than adapting them. Leave swaps empty.';

  return [
    `Create exactly ${settings.recipe_count} recipes.`,
    `Restrictions: ${list(settings.restrictions, 'none')}`,
    settings.restrictions?.length ? mode : '',
    `Proteins to choose from: ${list(settings.proteins, 'any')}`,
    `Nutrition goals: ${list(settings.nutrition, 'none')}`,
    settings.instructions?.trim() ? `Notes from the household:\n<notes>\n${settings.instructions.trim()}\n</notes>` : '',
    recentTitles.length ? `Recently suggested, so choose different dishes:\n${recentTitles.map((t) => `- ${t}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

async function generateRecipes(settings, recentTitles) {
  const client = new Anthropic({ maxRetries: 1 });
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: betaZodOutputFormat(RecipeList) },
    // If a safety filter wrongly declines, retry on another model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildPrompt(settings, recentTitles) }],
  }, { signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS) });

  const message = await stream.finalMessage();
  if (message.stop_reason !== 'end_turn') throw new Error(`Generation stopped early: ${message.stop_reason}`);
  const recipes = message.parsed_output?.recipes?.slice(0, settings.recipe_count);
  if (!recipes?.length) throw new Error('No recipes returned');
  return recipes;
}

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function recipesEmailHtml(recipes, userEmail) {
  const items = (tag, rows) => `<${tag} style="padding-left:20px;margin:6px 0 14px">${rows.map((r) => `<li style="margin-bottom:4px">${escapeHtml(r)}</li>`).join('')}</${tag}>`;
  const body = recipes.map((r) => `
    <h2 style="font-size:18px;margin:28px 0 4px">${escapeHtml(r.title)}</h2>
    <p style="margin:0 0 4px">${escapeHtml(r.summary)}</p>
    <p style="margin:0 0 10px;color:#666;font-size:13px">Serves ${r.servings} · ${r.total_minutes} min · about ${r.calories} cal, ${r.protein_g}g protein, ${r.carbs_g}g carbs, ${r.fat_g}g fat per serving</p>
    ${r.swaps.length ? `<p style="margin:0 0 10px"><b>Swaps:</b> ${escapeHtml(r.swaps.join('; '))}</p>` : ''}
    <b>Ingredients</b>${items('ul', r.ingredients)}
    <b>Steps</b>${items('ol', r.steps)}`).join('<hr style="border:none;border-top:1px solid #ddd">');

  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#18181A;max-width:600px">
    <h1 style="font-size:22px;margin:0">Your recipes</h1>
    ${body}
    <p style="margin-top:28px;color:#666;font-size:12px">These recipes are AI-generated. If you have an allergy, check every ingredient and label yourself. Sent by Trackro for ${escapeHtml(userEmail)}, who can change the schedule and recipients on the Recipes page.</p>
  </div>`;
}

async function emailRecipes(recipes, user, settings) {
  const extras = (settings.extra_emails || [])
    .filter((e) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(e))
    .slice(0, MAX_EXTRA_EMAILS);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transport.sendMail({
    from: { name: 'Trackro', address: process.env.SMTP_USER },
    to: user.email,
    bcc: extras,
    subject: `Your recipes: ${recipes[0].title} and ${recipes.length - 1} more`,
    html: recipesEmailHtml(recipes, user.email),
  });
}

// Fills in an existing pending recipe_lists row. Never throws: the outcome is
// recorded on the row, which is what the page reads.
export async function fulfilList(db, listId, user, settings, sendEmail) {
  const update = async (values) => {
    const { error } = await db.from('recipe_lists').update(values).eq('id', listId);
    if (error) console.error(`recipe list ${listId}: could not save`, error.message);
  };

  let recipes;
  try {
    const { data: recent, error } = await db.from('recipe_lists').select('recipes')
      .eq('user_id', user.id).eq('status', 'done')
      .order('created_at', { ascending: false }).limit(4);
    if (error) throw new Error(error.message);
    recipes = await generateRecipes(settings, recent.flatMap((l) => l.recipes.map((r) => r.title)));
  } catch (err) {
    console.error(`recipe list ${listId}: generation failed`, err.message);
    await update({ status: 'failed' });
    return 'failed';
  }
  await update({ status: 'done', recipes });

  if (sendEmail) {
    try {
      await emailRecipes(recipes, user, settings);
      await update({ email_status: 'sent' });
    } catch (err) {
      console.error(`recipe list ${listId}: email failed`, err.message);
      await update({ email_status: 'failed' });
      return 'email failed';
    }
  }
  return 'done';
}
