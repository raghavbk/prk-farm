import { createAdminClient } from "@/lib/supabase/admin";
import { buildNotifications, type ExpenseSnapshot, type NotificationEvent } from "@/lib/notifications";

// Writes in-app notifications (migration 015). Service role, because users
// can't insert them; callers must have authorized the change already.
// Best-effort like logAction: never throws and never blocks the save.

/** The expense as it is now. Take one before an edit or delete. */
export async function snapshotExpense(expenseId: string): Promise<ExpenseSnapshot | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("expenses")
      .select(
        "id, group_id, description, amount, date, paid_by, created_by, is_settlement, expense_splits(user_id, share_amount), expense_payers(user_id, amount)",
      )
      .eq("id", expenseId)
      .maybeSingle();
    if (error) throw error;
    return data as unknown as ExpenseSnapshot | null;
  } catch (e) {
    console.error("notifications: could not read expense", e);
    return null;
  }
}

/** Notify everyone else involved in an expense or settlement. */
export async function notifyExpenseChange(params: {
  event: NotificationEvent;
  tenantId: string;
  actorId: string;
  expenseId: string;
  /** Snapshot from before the change (edits and deletes). */
  before?: ExpenseSnapshot | null;
}): Promise<void> {
  const { event, tenantId, actorId, expenseId, before = null } = params;
  try {
    const after = event === "deleted" ? null : await snapshotExpense(expenseId);
    const source = after ?? before;
    if (!source) return;
    const rows = buildNotifications({ event, actorId, before, after }).map((n) => ({
      ...n,
      tenant_id: tenantId,
      actor_id: actorId,
      group_id: source.group_id,
      expense_id: after ? expenseId : null,
    }));
    if (rows.length === 0) return;
    const { error } = await createAdminClient().from("notifications").insert(rows);
    if (error) throw error;
  } catch (e) {
    console.error("notifications: could not notify", e);
  }
}
