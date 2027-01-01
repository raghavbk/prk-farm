-- 015: In-app notifications.
--
-- One row per recipient, written by server actions with the service role
-- (src/lib/notify.ts) when someone else adds, edits or deletes an expense or
-- settlement the recipient is part of. Recipients can read their own rows
-- and mark them read; nothing else.
--
-- Additive only: a new table. Idempotent: safe to re-run.

create table if not exists public.notifications (
  id          uuid        primary key default gen_random_uuid(),
  tenant_id   uuid        not null references public.tenants(id) on delete cascade,
  user_id     uuid        not null references public.profiles(id) on delete cascade,
  actor_id    uuid        references public.profiles(id) on delete set null,
  group_id    uuid        not null references public.groups(id) on delete cascade,
  -- Deleting the expense keeps the notification; it then links to the group.
  expense_id  uuid        references public.expenses(id) on delete set null,
  type        text        not null,
  -- Snapshot for display (description, amounts), so it still reads correctly
  -- after the expense changes or is deleted. See lib/notifications.ts.
  data        jsonb       not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,

  constraint notifications_type_check check (type in (
    'expense.created', 'expense.updated', 'expense.deleted',
    'settlement.recorded', 'settlement.updated', 'settlement.deleted'
  ))
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, tenant_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (user_id, tenant_id) where read_at is null;
create index if not exists notifications_expense_idx
  on public.notifications (expense_id) where expense_id is not null;

alter table public.notifications enable row level security;

-- Own rows only, and only while still a member of the tenant.
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated
  using (user_id = auth.uid() and public.is_tenant_member(tenant_id));

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update to authenticated
  using (user_id = auth.uid() and public.is_tenant_member(tenant_id))
  with check (user_id = auth.uid() and public.is_tenant_member(tenant_id));

-- Users can change read_at and no other column. Inserts are service role only.
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;
