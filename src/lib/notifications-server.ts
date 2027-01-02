import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { ymdInTimeZone } from "@/lib/timezone";
import { getViewerTimeZone } from "@/lib/timezone-server";
import {
  isReminder,
  notificationHref,
  notificationText,
  reminderText,
  type ActivityNotification,
  type NotificationRow,
} from "@/lib/notifications";

const LIMIT = 20;

export type NotificationFeed = { notifications: ActivityNotification[]; unreadCount: number };

// The user's latest notifications in this tenant, plus the exact unread
// count. cache()'d: the layout (mobile bell) and Overview share one fetch.
export const getNotificationFeed = cache(async (tenantId: string, userId: string): Promise<NotificationFeed> => {
  const supabase = await createClient();
  // Calendar reminders are brought up to date on load (migration 016).
  const { error: syncError } = await supabase.rpc("sync_my_reminders", { p_tenant_id: tenantId });
  if (syncError) console.error("notifications: could not update reminders", syncError);
  const today = ymdInTimeZone(await getViewerTimeZone());
  const [listRes, unreadRes] = await Promise.all([
    supabase
      .from("notifications")
      .select(
        "id, type, group_id, expense_id, data, created_at, read_at, actor:profiles!notifications_actor_id_fkey(display_name), groups(name)",
      )
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .is("read_at", null),
  ]);
  if (listRes.error) {
    console.error("notifications: could not load", listRes.error);
    return { notifications: [], unreadCount: 0 };
  }

  type Row = NotificationRow & { actor: { display_name: string } | null; groups: { name: string } | null };
  const rows = (listRes.data ?? []) as unknown as Row[];

  // Settlements name both parties; look up the ones that aren't the viewer.
  const ids = new Set(rows.flatMap((r) => (isReminder(r) ? [] : [r.data.fromId, r.data.toId])).filter((id): id is string => !!id));
  ids.delete(userId);
  const { data: people } = ids.size
    ? await supabase.from("profiles").select("id, display_name").in("id", [...ids])
    : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id as string, p.display_name as string]));

  return {
    notifications: rows.map((r) => ({
      id: r.id,
      text: isReminder(r)
        ? reminderText(r.data, today)
        : notificationText(r, r.actor?.display_name ?? "Someone", userId, (id) => names.get(id) ?? "a former member"),
      groupName: r.groups?.name ?? "",
      href: notificationHref(r),
      createdAt: r.created_at,
      read: r.read_at !== null,
    })),
    unreadCount: unreadRes.count ?? 0,
  };
});

export type PendingInvite = {
  id: string;
  token: string;
  tenant_id: string;
  role: "admin" | "member";
  expires_at: string;
  tenants: { name: string } | null;
};

// Invites to other tenants the user hasn't accepted. RLS lets invitees see
// their own; the active tenant is skipped because they're already in it.
export const getPendingInvites = cache(async (tenantId: string): Promise<PendingInvite[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("tenant_invites")
    .select("id, token, tenant_id, role, expires_at, tenants(name)")
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString());
  return ((data ?? []) as unknown as PendingInvite[]).filter((i) => i.tenant_id !== tenantId);
});

/** Pending invites as bell items. */
export function inviteItems(invites: PendingInvite[]) {
  return invites.map((i) => ({
    id: i.id,
    text: `You've been invited to join ${i.tenants?.name ?? "another tenant"}.`,
    href: `/auth/accept-invite?token=${encodeURIComponent(i.token)}`,
    action: `Accept ${i.tenants?.name ?? "invite"}`,
  }));
}
