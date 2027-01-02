import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkflowHeader } from "@/components/workflow-header";
import { PlanForm } from "@/components/plan-form";
import { I } from "@/components/ui/icons";
import { activityHref, isActivityCategory } from "@/lib/activities";
import { formatUpdatedAt } from "@/lib/format";
import { requireWorkflowGroup } from "@/lib/group-context-server";
import { canManageTenant } from "@/lib/platform";
import { completePlanHref, planHref } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";
import { getViewerTimeZone } from "@/lib/timezone-server";

export default async function EditPlanPage({ params }: { params: Promise<{ groupId: string; planId: string }> }) {
  const { groupId, planId } = await params;
  const { user, tenantId, group } = await requireWorkflowGroup(groupId, planHref(groupId, planId));

  const supabase = await createClient();
  const [{ data: row }, isAdmin, tz] = await Promise.all([
    supabase
      .from("farm_plans")
      .select(
        "id, category, title, planned_on, notes, remind_days_before, done_at, activity_id, created_by, created_at, profiles!farm_plans_created_by_fkey(display_name)",
      )
      .eq("id", planId)
      .eq("group_id", groupId)
      .maybeSingle(),
    canManageTenant(tenantId),
    getViewerTimeZone(),
  ]);
  if (!row) notFound();
  // Already done: show what was logged for it.
  if (row.done_at) redirect(row.activity_id ? activityHref(groupId, row.activity_id) : "/calendar");

  const canEdit = row.created_by === user.id || isAdmin;
  const by = (row.profiles as unknown as { display_name: string } | null)?.display_name ?? "a former member";

  return (
    <main className="mx-auto w-full max-w-[480px] px-5 sm:px-8 py-8 sm:py-10">
      <WorkflowHeader
        groupId={groupId}
        groupName={group.name}
        title={canEdit ? "Edit plan" : "Planned work"}
        preposition="in"
        description={`Planned by ${by}, ${formatUpdatedAt(row.created_at, tz)}`}
      />
      <Link href={completePlanHref(groupId, planId)} className="btn btn-accent w-full" style={{ marginTop: 20 }}>
        <I.check size={14} /> Mark done
      </Link>
      <PlanForm
        groupId={groupId}
        date={row.planned_on}
        initial={{
          id: row.id,
          category: isActivityCategory(row.category) ? row.category : "other",
          title: row.title,
          notes: row.notes,
          remind_days_before: row.remind_days_before,
        }}
        canEdit={canEdit}
      />
    </main>
  );
}
