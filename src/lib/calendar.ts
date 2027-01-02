// Calendar page logic: months, and turning plans, due dates, activities and
// money into dated entries. Pure. Dates are calendar dates ("YYYY-MM-DD"),
// compared as strings.
import { activityHref, categoryInfo, isRealDate, type OpenFollowUp } from "@/lib/activities";
import { expenseHref } from "@/lib/expense-links";
import { completePlanHref, planHref } from "@/lib/plans";
import { addDaysYmd } from "@/lib/timezone";

export type CalendarShow = "all" | "plans" | "activities" | "money";

export function parseCalendarShow(v: string | string[] | undefined): CalendarShow {
  return v === "plans" || v === "activities" || v === "money" ? v : "all";
}

export function parseDay(v: string | string[] | undefined): string | null {
  return typeof v === "string" && isRealDate(v) ? v : null;
}

/** "YYYY-MM" from ?month=, or null. */
export function parseMonth(v: string | string[] | undefined): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}$/.test(v) && isRealDate(`${v}-01`) ? v : null;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** The month's weeks, Sunday first, padded with the neighbouring months' days. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  let day = addDaysYmd(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  const next = `${addMonths(month, 1)}-01`;
  const weeks: string[][] = [];
  while (day < next) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDaysYmd(day, i)));
    day = addDaysYmd(day, 7);
  }
  return weeks;
}

export type CalendarEntry = {
  id: string;
  /** plan = planned work; due = an activity's "Next due" date. */
  kind: "plan" | "due" | "activity" | "expense" | "settlement";
  date: string;
  title: string;
  groupName: string;
  /** Category label, or who paid. */
  detail: string;
  href: string;
  /** Category colour (oklch hue); null for money and "Other". */
  hue: number | null;
  overdue: boolean;
  amount?: number;
  /** Plans and due dates: where "Mark done" goes. */
  doneHref?: string;
};

export type PlanRow = {
  id: string;
  group_id: string;
  category: string;
  title: string;
  planned_on: string;
  groups: { name: string } | null;
};
export type CalendarActivityRow = {
  id: string;
  group_id: string;
  category: string;
  title: string;
  date: string;
  follow_up_on: string | null;
  created_at: string;
  groups: { name: string } | null;
};
export type CalendarMoneyRow = {
  id: string;
  group_id: string;
  amount: number | string;
  date: string;
  is_settlement: boolean | null;
  /** Display text and payer, already resolved. */
  title: string;
  payer: string;
  groups: { name: string } | null;
};

const hueOf = (category: string) => (categoryInfo(category).key === "other" ? null : categoryInfo(category).hue);

export function planEntry(p: PlanRow, today: string): CalendarEntry {
  return {
    id: `plan-${p.id}`,
    kind: "plan",
    date: p.planned_on,
    title: p.title,
    groupName: p.groups?.name ?? "",
    detail: categoryInfo(p.category).label,
    href: planHref(p.group_id, p.id),
    hue: hueOf(p.category),
    overdue: p.planned_on < today,
    doneHref: completePlanHref(p.group_id, p.id),
  };
}

export function dueEntry(a: OpenFollowUp<CalendarActivityRow>): CalendarEntry {
  return {
    id: `due-${a.id}`,
    kind: "due",
    date: a.follow_up_on,
    title: a.title,
    groupName: a.groups?.name ?? "",
    detail: categoryInfo(a.category).label,
    href: activityHref(a.group_id, a.id),
    hue: hueOf(a.category),
    overdue: a.overdue,
    // Logging the next activity of this kind closes the follow-up.
    doneHref: `/groups/${encodeURIComponent(a.group_id)}/activities/new?next=${encodeURIComponent(a.id)}`,
  };
}

export function activityEntry(a: CalendarActivityRow): CalendarEntry {
  return {
    id: `activity-${a.id}`,
    kind: "activity",
    date: a.date,
    title: a.title,
    groupName: a.groups?.name ?? "",
    detail: categoryInfo(a.category).label,
    href: activityHref(a.group_id, a.id),
    hue: hueOf(a.category),
    overdue: false,
  };
}

export function moneyEntry(e: CalendarMoneyRow): CalendarEntry {
  return {
    id: `money-${e.id}`,
    kind: e.is_settlement ? "settlement" : "expense",
    date: e.date,
    title: e.title,
    groupName: e.groups?.name ?? "",
    detail: e.is_settlement ? "Settlement" : `Paid by ${e.payer}`,
    href: expenseHref(e.group_id, e.id),
    hue: null,
    overdue: false,
    amount: Number(e.amount),
  };
}

const KIND_ORDER: CalendarEntry["kind"][] = ["plan", "due", "activity", "expense", "settlement"];

/** Entries per day: what's to be done first, then what was done, then money. */
export function entriesByDay(entries: readonly CalendarEntry[]): Map<string, CalendarEntry[]> {
  const byDay = new Map<string, CalendarEntry[]>();
  for (const e of entries) {
    const list = byDay.get(e.date);
    if (list) list.push(e);
    else byDay.set(e.date, [e]);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }
  return byDay;
}

/** Link to a day, used by reminders. */
export function calendarDayHref(day: string): string {
  return `/calendar?day=${day}`;
}
