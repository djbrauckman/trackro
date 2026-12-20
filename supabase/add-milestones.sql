-- Trackro: add the dashboard milestone to an existing install.
-- New installs don't need this; schema.sql already includes these columns.
-- Safe to run more than once.
alter table goals
  add column if not exists milestone_title text,
  add column if not exists milestone_start date,
  add column if not exists milestone_end date,
  add column if not exists milestone_target_mi numeric;
