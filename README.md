# Trackro

A weight, exercise, and macro tracker with dashboards. Each person signs in with their own account and sees only their own data. Plain HTML/CSS/JS, no build step — open the files directly or serve them statically. Data lives in Supabase (Postgres) so it syncs between your phone and laptop.

## 1. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and create a free account/project.
2. In the SQL editor, run the contents of [`supabase/schema.sql`](supabase/schema.sql) to create the tables.
3. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key.

## 2. Configure the app

Copy [`js/config.example.js`](js/config.example.js) to `js/config.js` (gitignored) and fill in your values:

```js
const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-ANON-KEY';
```

The anon key ships to every visitor's browser, which is normal for Supabase. What protects the data is Supabase Auth plus the row level security policies in [`supabase/schema.sql`](supabase/schema.sql): each signed-in user can only read and write their own rows, and signed-out requests get nothing. Never put the `service_role` key in this file, because it bypasses those policies.

### Accounts

- In Supabase, go to **Authentication → URL Configuration**. Set **Site URL** to your deployed address and add each page you use to **Redirect URLs** (e.g. `https://your-app.vercel.app/**` and `http://localhost:3000/**`). Confirmation and password reset emails link there.
- Anyone with the app's URL can create an account. They can't see your data, but if you'd rather keep signups closed, turn off new user signups in the Authentication settings and add people from **Authentication → Users**.

### Upgrading from the passcode version

1. Export a backup of your tables.
2. In **Authentication → Users**, add a user for yourself with **Auto Confirm User** ticked.
3. Put that email in [`supabase/add-user-accounts.sql`](supabase/add-user-accounts.sql) and run it in the SQL editor. It assigns all existing data to that account.
4. Deploy the new code straight away: the old version can't read the data once the script has run.
5. Remove `APP_PASSCODE` from `js/config.js` and your Vercel environment variables. It's no longer used.

If your database was set up before milestones existed, also run [`supabase/add-milestones.sql`](supabase/add-milestones.sql).

## 3. Run it locally

Any static file server works, e.g.:

```bash
npx serve .
# or
python3 -m http.server
```

Then open `http://localhost:<port>` in your browser.

## 4. Deploy

Because `js/config.js` is gitignored (see above), it won't exist in a fresh clone or in Vercel's git-based build — you need to get it there one of two ways:

**Option A — Vercel CLI from your machine** (simplest, no env vars needed): the CLI uploads your local working directory as-is, including the untracked `js/config.js` you already have locally.

```bash
npx vercel
```

**Option B — connect the GitHub repo in the Vercel dashboard** (enables auto-deploy on push): Vercel clones from GitHub, so it never sees your local `js/config.js`. Instead, `scripts/generate-config.js` regenerates it at build time from environment variables:

1. In the Vercel project settings, set **Framework Preset** to "Other".
2. Set **Build Command** to `node scripts/generate-config.js`.
3. Set **Output Directory** to `.` (repo root).
4. Under **Environment Variables**, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` with your real values.

Any other static host (Netlify, GitHub Pages, Cloudflare Pages) works the same way as Option A, as long as you upload `js/config.js` alongside the rest of the files.

## Recipes (optional)

The Recipes page needs the app hosted on Vercel: two small functions in `api/` call Claude and send the email, and `vercel.json` runs the scheduled one daily at 13:00 UTC.

1. Run [`supabase/add-recipes.sql`](supabase/add-recipes.sql) in the Supabase SQL editor.
2. Add these in Vercel under **Settings → Environment Variables**, then redeploy. They are secrets: never put them in `js/config.js`.

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Already set if you deploy from GitHub |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API keys |
| `ANTHROPIC_API_KEY` | From [platform.claude.com](https://platform.claude.com). Set a monthly spend limit there too |
| `RECIPE_ALLOWED_EMAILS` | Comma-separated Trackro logins allowed to generate recipes |
| `SMTP_USER` | Gmail address that sends the emails |
| `SMTP_PASS` | A Gmail [app password](https://myaccount.google.com/apppasswords), not your normal password |
| `CRON_SECRET` | A long random string of letters and numbers |

Each user can generate 10 lists per 24 hours. To send through another provider, also set `SMTP_HOST` and `SMTP_PORT`.

## Food search (optional)

The Macros page can search the [USDA FoodData Central](https://fdc.nal.usda.gov/) database (public domain) through `api/food-search.mjs`. Get a free key at [api.data.gov/signup](https://api.data.gov/signup) and add it in Vercel as `FDC_API_KEY`, next to `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the Recipes section. The key allows 1,000 USDA requests an hour, and each search uses two.

## Install to your home screen

Trackro is a PWA — on your phone, open the deployed site and use "Add to Home Screen" (iOS Safari) or the install prompt (Android Chrome) to get an app icon and a standalone window without browser chrome. `manifest.json` and `sw.js` (a minimal service worker that caches the static shell for offline/flaky-connection boot) are already wired up on every page.

## Pages

- **Dashboard** (`index.html`) — overview: weight trend, today's macros vs targets, weekly exercise volume.
- **Weight** (`weight.html`) — log body weight, see trend + history.
- **Exercise** (`exercise.html`) — log workouts (cardio/lifting/core), see weekly session volume + history.
- **Running progress** (`running.html`) — daily miles from cardio entries for each month of the current year, with a pace line and each month's total miles and average pace.
- **Macros** (`macros.html`) — log food/macros per meal (search the USDA food database or enter them yourself), see today vs targets + calorie trend + history.
- **Recipes** (`recipes.html`) — set allergies, proteins, nutrition goals and notes, then generate recipes on demand or have them emailed on chosen days.
- **Goals** (`goals.html`) — set target weight, daily intake targets used by the progress bars, and the milestone (title, dates, target miles) tracked by the dashboard wheel.
