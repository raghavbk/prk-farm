// Planned farm work (farm_plans, migration 016): what the group intends to do
// and when. Marking a plan done logs a farm activity (lib/activities.ts).
import { categoryInfo, formText, isActivityCategory, isRealDate, type ActivityCategory } from "@/lib/activities";

export type PlanInput = {
  category: ActivityCategory;
  title: string;
  planned_on: string;
  notes: string | null;
  remind_days_before: number | null;
};

/** Reminder choices. Each also reminds on the day, except "none". */
export const REMIND_OPTIONS: { value: string; label: string; days: number | null }[] = [
  { value: "0", label: "On the day", days: 0 },
  { value: "1", label: "1 day before, and on the day", days: 1 },
  { value: "3", label: "3 days before, and on the day", days: 3 },
  { value: "7", label: "1 week before, and on the day", days: 7 },
  { value: "none", label: "No reminder", days: null },
];

export function parsePlanForm(fd: FormData): { value: PlanInput } | { error: string } {
  const category = formText(fd, "category");
  if (!isActivityCategory(category)) return { error: "Choose what kind of work this is" };

  // A blank title falls back to the category name ("Pump set").
  const title = (formText(fd, "title") || categoryInfo(category).label).replace(/\s+/g, " ");
  if (title.length > 120) return { error: "Keep the title to 120 characters or fewer" };

  const plannedOn = formText(fd, "planned_on");
  if (!isRealDate(plannedOn)) return { error: "Date is required" };

  const notes = formText(fd, "notes");
  if (notes.length > 2000) return { error: "Notes must be 2,000 characters or fewer" };

  const remind = REMIND_OPTIONS.find((o) => o.value === formText(fd, "remind"));
  if (!remind) return { error: "Choose when to be reminded" };

  return {
    value: { category, title, planned_on: plannedOn, notes: notes || null, remind_days_before: remind.days },
  };
}

/** Where "Plan work" goes: the group's form, or the group picker. */
export function newPlanHref(groupId: string | null | undefined, date?: string | null): string {
  if (!groupId) return "/groups";
  return `/groups/${encodeURIComponent(groupId)}/plans/new${date ? `?date=${date}` : ""}`;
}

export function planHref(groupId: string, planId: string): string {
  return `/groups/${encodeURIComponent(groupId)}/plans/${encodeURIComponent(planId)}/edit`;
}

/** Log activity, pre-filled from the plan; saving it marks the plan done. */
export function completePlanHref(groupId: string, planId: string): string {
  return `/groups/${encodeURIComponent(groupId)}/activities/new?plan=${encodeURIComponent(planId)}`;
}
