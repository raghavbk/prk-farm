import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveTenantId } from "@/lib/tenant";
import { canManageTenant } from "@/lib/platform";

export type GroupActionContext = {
  userId: string;
  tenantId: string;
  groupId: string;
  isAdmin: boolean;
  isMember: boolean;
};

// Check for server actions on a group's farm activities and plans: the group
// must be in the active tenant, and the user a member of it (or a tenant
// admin, who writes through the service role like expenses do).
export async function groupContext(groupId: string): Promise<GroupActionContext | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Not authenticated" };
  const tenantId = await getActiveTenantId();
  if (!tenantId) return { error: "No active tenant" };
  if (!groupId) return { error: "Group not found" };

  const supabase = await createClient();
  const [{ data: group }, { data: membership }, isAdmin] = await Promise.all([
    supabase.from("groups").select("id").eq("id", groupId).eq("tenant_id", tenantId).maybeSingle(),
    supabase.from("group_members").select("user_id").eq("group_id", groupId).eq("user_id", user.id).maybeSingle(),
    canManageTenant(tenantId),
  ]);
  if (!group) return { error: "Group not found" };
  if (!membership && !isAdmin) return { error: "You are not a member of this group" };
  return { userId: user.id, tenantId, groupId, isAdmin, isMember: !!membership };
}
