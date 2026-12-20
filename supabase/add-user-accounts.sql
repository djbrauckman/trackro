-- Trackro: move an existing single-user install to per-user accounts.
--
-- Only for databases created before accounts existed. New installs just run
-- schema.sql. Before running this:
--   1. Create your account: Supabase dashboard → Authentication → Users →
--      Add user → Create new user (tick "Auto Confirm User").
--   2. Put that account's email in owner_email below.
--   3. Export a backup of your tables.
--
-- All existing rows are assigned to that account. Everything runs in one
-- transaction, so if any step fails, nothing changes.

begin;

do $$
declare
  owner_email constant text := 'YOUR-EMAIL@example.com';
  owner_id uuid;
  t text;
  p record;
begin
  select id into owner_id from auth.users where lower(email) = lower(owner_email);
  if owner_id is null then
    raise exception 'No account found for "%". Create it under Authentication → Users first.', owner_email;
  end if;

  foreach t in array array['weight_entries', 'exercise_entries', 'exercise_items', 'macro_entries', 'common_foods', 'goals'] loop
    execute format('alter table public.%I add column user_id uuid references auth.users(id) on delete cascade', t);
    execute format('update public.%I set user_id = %L', t, owner_id);
    execute format('alter table public.%I alter column user_id set default auth.uid(), alter column user_id set not null', t);

    -- Drop every old policy: a single leftover open one would expose all rows.
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Goals: one row per user instead of a single row with id = 1.
alter table goals drop constraint goals_singleton;
alter table goals drop constraint goals_pkey;
alter table goals drop column id;
alter table goals add primary key (user_id);

-- Common food names only need to be unique within one user's list.
alter table common_foods drop constraint common_foods_name_key;
alter table common_foods add constraint common_foods_user_name_key unique (user_id, name);

create index weight_entries_user_logged_idx on weight_entries (user_id, logged_at desc);
create index exercise_entries_user_logged_idx on exercise_entries (user_id, logged_at desc);
create index macro_entries_user_logged_idx on macro_entries (user_id, logged_at desc);
drop index if exists weight_entries_logged_at_idx;
drop index if exists exercise_entries_logged_at_idx;
drop index if exists macro_entries_logged_at_idx;
drop index if exists common_foods_name_idx;

-- Keep these policies in sync with schema.sql.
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

commit;
