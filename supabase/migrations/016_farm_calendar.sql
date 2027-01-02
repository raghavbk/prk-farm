-- 016: Farm calendar — planned work and reminders.
--
--   * farm_plans: work planned for a date. Kept apart from farm_activities
--     (work that was done), so a plan never shows on the Timeline or closes a
--     "Next due" follow-up. Logging the activity marks the plan done.
--   * Reminders are notifications (015) for everyone in the group: for open
--     plans, and for activities' open "Next due" dates. There is no cron:
--     sync_my_reminders() brings the caller's reminders up to date when the
--     app loads, which is all an in-app notification needs.
--
-- Additive only: existing rows are not changed. Idempotent: safe to re-run.

-- ---------------------------------------------------------------------------
-- Planned work
-- ---------------------------------------------------------------------------
create table if not exists public.farm_plans (
  id                  uuid        primary key default gen_random_uuid(),
  group_id            uuid        not null references public.groups(id) on delete cascade,
  category            text        not null,
  title               text        not null,
  planned_on          date        not null,
  notes               text,
  -- Days before planned_on to remind, as well as on the day. 0 = only on the
  -- day; null = no reminder.
  remind_days_before  smallint    default 1,
  done_at             timestamptz,
  activity_id         uuid        references public.farm_activities(id) on delete set null,
  created_by          uuid        references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  -- Same list as farm_activities (014).
  constraint farm_plans_category_check check (category in (
    'planting', 'fertiliser', 'spraying', 'weeding', 'pruning', 'harvest', 'soil_test',
    'land_prep', 'irrigation', 'borewell', 'fencing', 'buildings',
    'pump_set', 'electricity', 'machinery', 'cctv',
    'labour', 'visit', 'documents', 'livestock', 'weather', 'other'
  )),
  constraint farm_plans_title_check check (char_length(btrim(title)) between 1 and 120),
  constraint farm_plans_notes_check check (notes is null or char_length(notes) <= 2000),
  constraint farm_plans_remind_check check (remind_days_before between 0 and 30)
);

create index if not exists farm_plans_open_idx
  on public.farm_plans (group_id, planned_on) where done_at is null;
create index if not exists farm_plans_activity_idx
  on public.farm_plans (activity_id) where activity_id is not null;

-- Keeps updated_at current and created_by fixed (014).
drop trigger if exists farm_plans_touch on public.farm_plans;
create trigger farm_plans_touch
  before update on public.farm_plans
  for each row execute function public.farm_activities_touch();

alter table public.farm_plans enable row level security;

-- Same rules as farm_activities: the tenant sees them, group members add
-- them as themselves, the creator edits or deletes. Admin edits, and another
-- member marking a plan done, go through the service role after a check.
drop policy if exists "farm_plans_select" on public.farm_plans;
create policy "farm_plans_select" on public.farm_plans
  for select to authenticated
  using (public.is_tenant_member(public.get_group_tenant(group_id)));

drop policy if exists "farm_plans_insert" on public.farm_plans;
create policy "farm_plans_insert" on public.farm_plans
  for insert to authenticated
  with check (created_by = auth.uid() and public.is_group_member(group_id, auth.uid()));

drop policy if exists "farm_plans_update" on public.farm_plans;
create policy "farm_plans_update" on public.farm_plans
  for update to authenticated
  using (created_by = auth.uid())
  with check (public.is_group_member(group_id, auth.uid()));

drop policy if exists "farm_plans_delete" on public.farm_plans;
create policy "farm_plans_delete" on public.farm_plans
  for delete to authenticated
  using (created_by = auth.uid());

revoke all on public.farm_plans from anon;

-- ---------------------------------------------------------------------------
-- Reminders
-- ---------------------------------------------------------------------------
-- Identifies what a reminder is for, e.g. "plan:<id>:2027-01-05:due".
alter table public.notifications add column if not exists reminder_key text;

create unique index if not exists notifications_reminder_idx
  on public.notifications (user_id, reminder_key) where reminder_key is not null;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'expense.created', 'expense.updated', 'expense.deleted',
  'settlement.recorded', 'settlement.updated', 'settlement.deleted',
  'reminder.plan', 'reminder.follow_up'
));

-- Make the caller's reminders in one tenant match what is open now:
--   * add one the day(s) before, replaced by one on the day it's due;
--   * remove it once the work is logged, moved, deleted, or the caller has
--     left the group.
-- SECURITY DEFINER because users can't insert notifications; it only ever
-- touches the caller's own reminder rows. "Today" is India time, the app's
-- default zone.
create or replace function public.sync_my_reminders(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if v_user is null or not public.is_tenant_member(p_tenant_id) then
    return;
  end if;

  with sources as (
    select 'plan' as source, p.id, p.group_id, p.title, p.planned_on as due_on, p.remind_days_before::int as lead
    from public.farm_plans p
    where p.done_at is null and p.remind_days_before is not null
    union all
    -- Open follow-ups, as in openFollowUps() (src/lib/activities.ts): closed
    -- by a later activity of the same kind in the same group.
    select 'follow_up', a.id, a.group_id, a.title, a.follow_up_on, 1
    from public.farm_activities a
    where a.follow_up_on is not null
      and not exists (
        select 1 from public.farm_activities o
        where o.group_id = a.group_id and o.category = a.category and o.id <> a.id
          and (o.date > a.date or (o.date = a.date and o.created_at > a.created_at))
      )
  ),
  wanted as (
    select
      s.*,
      case when v_today >= s.due_on then s.due_on else s.due_on - s.lead end as remind_on,
      s.source || ':' || s.id || ':' || to_char(s.due_on, 'YYYY-MM-DD') || ':'
        || case when v_today >= s.due_on then 'due' else 'before' end as reminder_key
    from sources s
    join public.groups g on g.id = s.group_id and g.tenant_id = p_tenant_id
    join public.group_members gm on gm.group_id = s.group_id and gm.user_id = v_user
    where v_today >= s.due_on - s.lead
  ),
  removed as (
    delete from public.notifications n
    where n.user_id = v_user
      and n.tenant_id = p_tenant_id
      and n.reminder_key is not null
      and not exists (select 1 from wanted w where w.reminder_key = n.reminder_key)
  )
  insert into public.notifications (tenant_id, user_id, group_id, type, data, reminder_key, created_at)
  select
    p_tenant_id, v_user, w.group_id, 'reminder.' || w.source,
    jsonb_build_object('title', w.title, 'dueOn', to_char(w.due_on, 'YYYY-MM-DD')),
    w.reminder_key,
    -- When it became due (6 am), not when the app happened to be opened.
    least(now(), (w.remind_on + time '06:00') at time zone 'Asia/Kolkata')
  from wanted w
  -- Long-forgotten dates stay on the calendar but don't start a reminder.
  where w.due_on >= v_today - 30
  on conflict (user_id, reminder_key) where reminder_key is not null
    do update set data = excluded.data
    where notifications.data is distinct from excluded.data;
end;
$$;

revoke all on function public.sync_my_reminders(uuid) from public, anon;
grant execute on function public.sync_my_reminders(uuid) to authenticated;
