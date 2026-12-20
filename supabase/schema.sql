-- Trackro schema
-- Run this in the Supabase SQL editor for a new project.
-- Upgrading an install from before user accounts? Run add-user-accounts.sql instead.

create extension if not exists "pgcrypto";

create table if not exists weight_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logged_at date not null,
  weight_lbs numeric not null,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists exercise_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logged_at date not null,
  exercise_name text not null,
  category text not null default 'cardio', -- cardio | lifting | core
  duration_min numeric,
  sets integer,
  reps integer,
  load_lbs numeric,
  distance_mi numeric,
  pace_sec_per_mi numeric,
  calories_burned numeric,
  details text, -- itemized exercise breakdown for lifting/core workouts
  notes text,
  created_at timestamptz not null default now()
);

-- Adds columns for installs that already ran the table creation above.
alter table exercise_entries add column if not exists pace_sec_per_mi numeric;
alter table exercise_entries add column if not exists details text;

-- One row per exercise within a lifting/core workout (exercise_entries is the
-- workout header — date, title, duration, calories, notes).
create table if not exists exercise_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_entry_id uuid not null references exercise_entries(id) on delete cascade,
  position integer not null default 0,
  name text not null,
  sets integer,
  reps integer,
  load_lbs numeric,
  notes text,
  created_at timestamptz not null default now()
);

-- Adds the column for installs that already ran the table creation above.
alter table exercise_items add column if not exists notes text;

create table if not exists macro_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logged_at date not null,
  meal_name text not null default 'Meal',
  food_name text not null,
  calories numeric not null default 0,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists common_foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  calories numeric not null default 0,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  created_at timestamptz not null default now(),
  constraint common_foods_user_name_key unique (user_id, name)
);

-- One row per user, created the first time they save targets.
create table if not exists goals (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  target_weight_lbs numeric,
  target_calories numeric,
  target_protein_g numeric,
  target_carbs_g numeric,
  target_fat_g numeric,
  -- Distance goal shown on the dashboard wheel.
  milestone_title text,
  milestone_start date,
  milestone_end date,
  milestone_target_mi numeric,
  updated_at timestamptz not null default now()
);

create index if not exists weight_entries_user_logged_idx on weight_entries (user_id, logged_at desc);
create index if not exists exercise_entries_user_logged_idx on exercise_entries (user_id, logged_at desc);
create index if not exists exercise_items_entry_idx on exercise_items (exercise_entry_id);
create index if not exists macro_entries_user_logged_idx on macro_entries (user_id, logged_at desc);

-- Each signed-in user can only read and write their own rows. Signed-out
-- requests match no policy, so they get nothing.
alter table weight_entries enable row level security;
alter table exercise_entries enable row level security;
alter table exercise_items enable row level security;
alter table macro_entries enable row level security;
alter table common_foods enable row level security;
alter table goals enable row level security;

create policy "own rows" on weight_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on exercise_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on macro_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on common_foods for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rows" on goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Items must also belong to one of the user's own workouts.
create policy "own rows" on exercise_items for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from exercise_entries e
      where e.id = exercise_entry_id and e.user_id = (select auth.uid())
    )
  );
