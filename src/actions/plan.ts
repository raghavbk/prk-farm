"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAction } from "@/lib/audit";
import { calendarDayHref } from "@/lib/calendar";
import { groupContext, type GroupActionContext } from "@/lib/group-action-context";
import { parsePlanForm } from "@/lib/plans";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export type PlanResult = { error: string } | undefined;

function done(day: string): never {
  revalidatePath("/calendar");
  redirect(calendarDayHref(day));
}

export async function createPlan(_prev: PlanResult, formData: FormData): Promise<PlanResult> {
  const ctx = await groupContext(String(formData.get("groupId") ?? ""));
  if ("error" in ctx) return ctx;
  const parsed = parsePlanForm(formData);
  if ("error" in parsed) return parsed;

  // Members insert with their own JWT (RLS checks membership). An admin who
  // isn't in the group goes through the service role.
  const writer = ctx.isMember ? await createClient() : createAdminClient();
  const { data, error } = await writer
    .from("farm_plans")
    .insert({ ...parsed.value, group_id: ctx.groupId, created_by: ctx.userId })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "Couldn't save the plan" };

  await logAction({
    tenantId: ctx.tenantId,
    action: "plan.created",
    resourceType: "farm_plan",
    resourceId: data.id,
    metadata: { groupId: ctx.groupId, category: parsed.value.category, plannedOn: parsed.value.planned_on },
  });
  done(parsed.value.planned_on);
}

// The plan, if the caller may edit or delete it, and the client to do it with.
async function loadEditable(planId: string, ctx: GroupActionContext) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("farm_plans")
    .select("id, group_id, planned_on, created_by, done_at")
    .eq("id", planId)
    .maybeSingle();
  // The posted group must be the plan's group (don't trust the client).
  if (!data || data.group_id !== ctx.groupId) return { error: "Plan not found" };
  if (data.done_at) return { error: "This plan is already done" };
  if (data.created_by !== ctx.userId && !ctx.isAdmin) {
    return { error: "Only the person who planned this, or an admin, can change it" };
  }
  const writer = data.created_by === ctx.userId && ctx.isMember ? supabase : createAdminClient();
  return { writer, plannedOn: data.planned_on as string };
}

export async function updatePlan(_prev: PlanResult, formData: FormData): Promise<PlanResult> {
  const ctx = await groupContext(String(formData.get("groupId") ?? ""));
  if ("error" in ctx) return ctx;
  const planId = String(formData.get("planId") ?? "");
  const plan = await loadEditable(planId, ctx);
  if ("error" in plan) return { error: plan.error! };
  const parsed = parsePlanForm(formData);
  if ("error" in parsed) return parsed;

  const { error } = await plan.writer
    .from("farm_plans")
    .update(parsed.value)
    .eq("id", planId)
    .eq("group_id", ctx.groupId);
  if (error) return { error: error.message };

  await logAction({
    tenantId: ctx.tenantId,
    action: "plan.updated",
    resourceType: "farm_plan",
    resourceId: planId,
    metadata: { groupId: ctx.groupId, plannedOn: parsed.value.planned_on },
  });
  done(parsed.value.planned_on);
}

export async function deletePlan(_prev: PlanResult, formData: FormData): Promise<PlanResult> {
  const ctx = await groupContext(String(formData.get("groupId") ?? ""));
  if ("error" in ctx) return ctx;
  const planId = String(formData.get("planId") ?? "");
  const plan = await loadEditable(planId, ctx);
  if ("error" in plan) return { error: plan.error! };

  const { error } = await plan.writer.from("farm_plans").delete().eq("id", planId).eq("group_id", ctx.groupId);
  if (error) return { error: error.message };

  await logAction({
    tenantId: ctx.tenantId,
    action: "plan.deleted",
    resourceType: "farm_plan",
    resourceId: planId,
    metadata: { groupId: ctx.groupId },
  });
  done(plan.plannedOn!);
}
