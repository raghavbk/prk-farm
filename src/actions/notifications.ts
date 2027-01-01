"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveTenantId } from "@/lib/tenant";

export type MarkReadResult = { error?: string };

// Mark notifications read: one by id, or everything up to `through` (the
// newest one on screen, so any that arrived since stay unread). RLS limits
// both to the caller's own rows.
export async function markNotificationsRead(
  target: { id: string } | { through: string },
): Promise<MarkReadResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Not authenticated" };
  const tenantId = await getActiveTenantId();
  if (!tenantId) return { error: "No active tenant" };

  const supabase = await createClient();
  const query = supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("user_id", user.id)
    .is("read_at", null);
  const { error } = await ("id" in target ? query.eq("id", target.id) : query.lte("created_at", target.through));
  if (error) return { error: error.message };

  refresh();
  return {};
}
