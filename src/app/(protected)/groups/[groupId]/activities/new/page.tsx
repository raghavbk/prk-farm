import { WorkflowHeader } from "@/components/workflow-header";
import { ActivityForm } from "@/components/activity-form";
import { isActivityCategory } from "@/lib/activities";
import { requireWorkflowGroup } from "@/lib/group-context-server";
import { activityExpenseOptions } from "@/lib/activity-expenses-server";
import { createClient } from "@/lib/supabase/server";
import { getViewerTimeZone } from "@/lib/timezone-server";
import { ymdInTimeZone } from "@/lib/timezone";

const UUID = /^[0-9a-f-]{36}$/i;
const asId = (v: string | string[] | undefined) => (typeof v === "string" && UUID.test(v) ? v : null);

// ?plan=<id> marks a plan done (pre-filled from it). ?next=<activity id> logs
// the next one of that activity's kind, which closes its "Next due" date.
export default async function NewActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ plan?: string | string[]; next?: string | string[] }>;
}) {
  const { groupId } = await params;
  const sp = await searchParams;
  const planId = asId(sp.plan);
  const nextId = planId ? null : asId(sp.next);
  const query = planId ? `?plan=${planId}` : nextId ? `?next=${nextId}` : "";
  const { group } = await requireWorkflowGroup(groupId, `/groups/${groupId}/activities/new${query}`);

  const supabase = await createClient();
  const [expenses, tz, planRes, previousRes] = await Promise.all([
    activityExpenseOptions(groupId),
    getViewerTimeZone(),
    planId
      ? supabase
          .from("farm_plans")
          .select("id, category, title, notes")
          .eq("id", planId)
          .eq("group_id", groupId)
          .is("done_at", null)
          .maybeSingle()
      : null,
    nextId
      ? supabase.from("farm_activities").select("category, title").eq("id", nextId).eq("group_id", groupId).maybeSingle()
      : null,
  ]);
  const plan = planRes?.data ?? null;
  const source = plan ?? previousRes?.data ?? null;
  const prefill = source
    ? {
        planId: plan?.id as string | undefined,
        category: isActivityCategory(source.category) ? source.category : undefined,
        title: source.title as string,
        notes: (plan?.notes ?? null) as string | null,
      }
    : undefined;

  return (
    <main className="mx-auto w-full max-w-[480px] px-5 sm:px-8 py-8 sm:py-10">
      <WorkflowHeader
        groupId={groupId}
        groupName={group.name}
        title={source ? "Mark done" : "Log activity"}
        preposition="for"
        description={
          source
            ? "Check the details and save. It goes on the Timeline for everyone in the group."
            : "Work done on the farm. It goes on the Timeline for everyone in the group."
        }
      />
      <ActivityForm groupId={groupId} today={ymdInTimeZone(tz)} expenses={expenses} prefill={prefill} />
    </main>
  );
}
