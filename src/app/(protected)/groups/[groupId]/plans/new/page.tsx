import { WorkflowHeader } from "@/components/workflow-header";
import { PlanForm } from "@/components/plan-form";
import { parseDay } from "@/lib/calendar";
import { requireWorkflowGroup } from "@/lib/group-context-server";
import { newPlanHref } from "@/lib/plans";
import { ymdInTimeZone } from "@/lib/timezone";
import { getViewerTimeZone } from "@/lib/timezone-server";

export default async function NewPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { groupId } = await params;
  const date = parseDay((await searchParams).date);
  const { group } = await requireWorkflowGroup(groupId, newPlanHref(groupId, date));
  const today = ymdInTimeZone(await getViewerTimeZone());

  return (
    <main className="mx-auto w-full max-w-[480px] px-5 sm:px-8 py-8 sm:py-10">
      <WorkflowHeader
        groupId={groupId}
        groupName={group.name}
        title="Plan work"
        preposition="for"
        description="It goes on the Calendar for everyone in the group."
      />
      <PlanForm groupId={groupId} date={date ?? today} minDate={today} />
    </main>
  );
}
