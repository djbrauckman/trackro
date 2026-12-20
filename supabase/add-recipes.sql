-- Trackro: tables for the Recipes page. Run once in the SQL editor, after
-- schema.sql (new installs) or add-user-accounts.sql (older installs).

begin;

-- One row per user, created the first time they save the Recipes page.
create table recipe_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  restrictions text[] not null default '{}' check (cardinality(restrictions) <= 20),
  restriction_mode text not null default 'omit' check (restriction_mode in ('omit', 'alternatives')),
  proteins text[] not null default '{}' check (cardinality(proteins) <= 20),
  nutrition text[] not null default '{}' check (cardinality(nutrition) <= 20),
  instructions text check (length(instructions) <= 1000),
  recipe_count integer not null default 5 check (recipe_count between 5 and 10),
  schedule_days integer[] not null default '{}' check (schedule_days <@ array[0, 1, 2, 3, 4, 5, 6]), -- 0 = Sunday; empty = off
  extra_emails text[] not null default '{}' check (cardinality(extra_emails) <= 5),
  updated_at timestamptz not null default now()
);

-- Every generated list. Written only by the server (api/), never the browser:
-- the rows also enforce the daily generation limit.
create table recipe_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  email_status text check (email_status in ('sent', 'failed')), -- null = not emailed
  recipes jsonb,
  scheduled_for date, -- null = generated on demand
  created_at timestamptz not null default now(),
  -- Stops a repeated cron run from sending the same day's list twice.
  constraint recipe_lists_user_scheduled_key unique (user_id, scheduled_for)
);

create index recipe_lists_user_created_idx on recipe_lists (user_id, created_at desc);

alter table recipe_settings enable row level security;
alter table recipe_lists enable row level security;

create policy "own rows" on recipe_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "read own rows" on recipe_lists for select to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on recipe_settings to authenticated;
grant select on recipe_lists to authenticated;
grant select, insert, update, delete on recipe_settings, recipe_lists to service_role;

commit;
