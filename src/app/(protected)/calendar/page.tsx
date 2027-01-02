import Link from "next/link";
import { cookies } from "next/headers";
import { ViewTransition } from "react";
import { EntryList, MonthGrid } from "@/components/calendar-view";
import { I } from "@/components/ui/icons";
import { Segmented } from "@/components/ui/segmented";
import { logActivityHref, openFollowUps } from "@/lib/activities";
import { requireUserAndTenant } from "@/lib/auth";
import {
  activityEntry,
  addMonths,
  dueEntry,
  entriesByDay,
  moneyEntry,
  monthWeeks,
  parseCalendarShow,
  parseDay,
  parseMonth,
  planEntry,
  type CalendarActivityRow,
  type CalendarEntry,
  type CalendarShow,
  type PlanRow,
} from "@/lib/calendar";
import { formatCalendarDate } from "@/lib/format";
import { payerLabel } from "@/lib/payers";
import { newPlanHref } from "@/lib/plans";
import { displayDescription, settlementNames } from "@/lib/settlement-label";
import { createClient } from "@/lib/supabase/server";
import { ymdInTimeZone } from "@/lib/timezone";
import { getViewerTimeZone } from "@/lib/timezone-server";
import { ACTIVE_GROUP_COOKIE } from "@/lib/workflow";

type ExpenseRow = {
  id: string;
  group_id: string;
  description: string;
  amount: number;
  date: string;
  is_settlement: boolean | null;
  profiles: { display_name: string } | null;
  expense_payers: { user_id: string }[] | null;
  groups: { name: string } | null;
};

type SearchParams = Record<"month" | "day" | "group" | "show", string | string[] | undefined>;

const COMING_UP = 10;

export default async function CalendarPage({ searchParams }: { searchParams?: Promise<Partial<SearchParams>> } = {}) {
  const { tenantId } = await requireUserAndTenant();
  const sp = (await searchParams) ?? {};
  const show = parseCalendarShow(sp.show);
  const today = ymdInTimeZone(await getViewerTimeZone());
  const askedDay = parseDay(sp.day);
  const month = parseMonth(sp.month) ?? (askedDay ?? today).slice(0, 7);
  // With no day chosen, the current month opens on today.
  const day = askedDay ?? (today.startsWith(month) ? today : null);
  const weeks = monthWeeks(month);
  const from = weeks[0][0];
  const to = weeks[weeks.length - 1][6];

  const supabase = await createClient();
  const { data: groupRows } = await supabase.from("groups").select("id, name").eq("tenant_id", tenantId).order("name");
  const groups = groupRows ?? [];
  // ?group= narrows to one group (only one of this tenant's).
  const groupFilter = typeof sp.group === "string" && groups.some((g) => g.id === sp.group) ? sp.group : null;
  const groupIds = groupFilter ? [groupFilter] : groups.map((g) => g.id);

  const wantsWork = show !== "money" && groupIds.length > 0;
  const wantsMoney = (show === "all" || show === "money") && groupIds.length > 0;
  const [plansRes, activitiesRes, expensesRes] = await Promise.all([
    wantsWork && show !== "activities"
      ? supabase
          .from("farm_plans")
          .select("id, group_id, category, title, planned_on, groups!inner(name)")
          .in("group_id", groupIds)
          .is("done_at", null)
          .order("planned_on")
      : { data: [] },
    // Every activity, not just this month's: a later one closes an earlier
    // one's "Next due" date (openFollowUps).
    wantsWork
      ? supabase
          .from("farm_activities")
          .select("id, group_id, category, title, date, follow_up_on, created_at, groups!inner(name)")
          .in("group_id", groupIds)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
      : { data: [] },
    wantsMoney
      ? supabase
          .from("expenses")
          .select(
            "id, group_id, description, amount, date, is_settlement, profiles!expenses_paid_by_fkey(display_name), expense_payers(user_id), groups!inner(name)",
          )
          .in("group_id", groupIds)
          .gte("date", from)
          .lte("date", to)
          .order("created_at")
      : { data: [] },
  ]);

  const activities = (activitiesRes.data ?? []) as unknown as CalendarActivityRow[];
  const expenses = (expensesRes.data ?? []) as unknown as ExpenseRow[];
  const names = await settlementNames(supabase, expenses);

  // Everything still to do, whatever the month, soonest first.
  const toDo: CalendarEntry[] = [
    ...((plansRes.data ?? []) as unknown as PlanRow[]).map((p) => planEntry(p, today)),
    ...(show === "activities" ? [] : openFollowUps(activities, today).map(dueEntry)),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const byDay = entriesByDay([
    ...toDo,
    ...(show === "plans" ? [] : activities.map(activityEntry)),
    ...expenses.map((e) =>
      moneyEntry({
        ...e,
        title: displayDescription(e, (id) => names.get(id)),
        payer: payerLabel((e.profiles?.display_name ?? "Unknown").split(" ")[0], e.expense_payers?.length ?? 0),
      }),
    ),
  ]);

  const href = (next: { month?: string; day?: string; show?: CalendarShow; group?: string | null }) => {
    const q = new URLSearchParams();
    const g = next.group === undefined ? groupFilter : next.group;
    const s = next.show ?? show;
    if (next.day) q.set("day", next.day);
    else if (next.month) q.set("month", next.month);
    else if (askedDay && !sp.month) q.set("day", askedDay);
    else q.set("month", month);
    if (s !== "all") q.set("show", s);
    if (g) q.set("group", g);
    return `/calendar?${q}`;
  };

  // New entries go to the filtered group, else the active one, else the only
  // one, else the group picker.
  const activeGroupId = (await cookies()).get(ACTIVE_GROUP_COOKIE)?.value;
  const targetGroup =
    groupFilter ?? groups.find((g) => g.id === activeGroupId)?.id ?? (groups.length === 1 ? groups[0].id : null);
  const planDay = day && day >= today ? day : null;
  const monthLabel = (m: string) => formatCalendarDate(`${m}-01`, { month: "long", year: "numeric" });
  const dayEntries = day ? (byDay.get(day) ?? []) : [];

  return (
    <ViewTransition
      enter={{ "nav-forward": "slide-from-right", "nav-back": "slide-from-left", default: "none" }}
      exit={{ "nav-forward": "slide-to-left", "nav-back": "slide-to-right", default: "none" }}
      default="none"
    >
      <div style={{ viewTransitionName: "screen" }}>
        <div className="mx-auto" style={{ maxWidth: 1040, padding: "clamp(20px, 3vw, 32px) clamp(12px, 4vw, 40px) 56px" }}>
          <div className="eyebrow" style={{ marginBottom: 6 }}>
            Farm calendar
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <h1 className="serif" style={{ fontSize: "clamp(30px, 6vw, 44px)", margin: 0, letterSpacing: "-0.02em", lineHeight: 1 }}>
              {monthLabel(month)}
            </h1>
            <div style={{ display: "flex", gap: 8 }}>
              <Link href={logActivityHref(targetGroup)} className="btn btn-ghost">
                <I.leaf size={14} /> Log activity
              </Link>
              <Link href={newPlanHref(targetGroup, planDay)} className="btn btn-accent">
                <I.plus size={14} /> Plan work
              </Link>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "18px 0 14px" }}>
            <nav aria-label="Month" style={{ display: "flex", gap: 6 }}>
              <Link href={href({ month: addMonths(month, -1) })} className="btn btn-ghost" aria-label={`Previous: ${monthLabel(addMonths(month, -1))}`} style={arrow}>
                <I.chevronL size={14} />
              </Link>
              <Link href={href({ day: today })} className="btn btn-ghost" style={{ height: 34, fontSize: 12 }}>
                Today
              </Link>
              <Link href={href({ month: addMonths(month, 1) })} className="btn btn-ghost" aria-label={`Next: ${monthLabel(addMonths(month, 1))}`} style={arrow}>
                <I.chevron size={14} />
              </Link>
            </nav>
            <nav aria-label="Calendar filters" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Segmented
                label="Show"
                options={[
                  { key: "all", label: "Everything", href: href({ show: "all" }) },
                  { key: "plans", label: "Plans", href: href({ show: "plans" }) },
                  { key: "activities", label: "Activities", href: href({ show: "activities" }) },
                  { key: "money", label: "Money", href: href({ show: "money" }) },
                ]}
                current={show}
              />
              {groups.length > 1 && (
                <Segmented
                  label="Group"
                  options={[
                    { key: "", label: "All groups", href: href({ group: null }) },
                    ...groups.map((g) => ({ key: g.id, label: g.name, href: href({ group: g.id }) })),
                  ]}
                  current={groupFilter ?? ""}
                />
              )}
            </nav>
          </div>

          <MonthGrid month={month} weeks={weeks} byDay={byDay} today={today} selected={day} dayHref={(d) => href({ day: d })} />
          <p style={{ fontSize: 11, color: "var(--ink-3)", margin: "8px 4px 20px" }}>
            Ring: to do. Filled dot: done. Square: money.
          </p>

          <div className="grid gap-4 md:grid-cols-2" style={{ alignItems: "start" }}>
            {day && (
              <section aria-labelledby="calendar-day" className="card" style={{ padding: 16 }}>
                <h2 id="calendar-day" className="serif" style={{ fontSize: 20, margin: "0 0 6px" }}>
                  {formatCalendarDate(day, { weekday: "long", day: "numeric", month: "long" })}
                </h2>
                {dayEntries.length > 0 ? (
                  <EntryList entries={dayEntries} today={today} />
                ) : (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--ink-3)" }}>Nothing on this day.</p>
                )}
              </section>
            )}
            {(show === "all" || show === "plans") && (
              <section aria-labelledby="calendar-upcoming" className="card" style={{ padding: 16 }}>
                <h2 id="calendar-upcoming" className="serif" style={{ fontSize: 20, margin: "0 0 6px" }}>
                  Coming up
                </h2>
                {toDo.length > 0 ? (
                  <EntryList entries={toDo.slice(0, COMING_UP)} today={today} withDate />
                ) : (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--ink-3)" }}>
                    Nothing planned. Plan work, or set &ldquo;Next due&rdquo; when you log an activity.
                  </p>
                )}
                {toDo.length > COMING_UP && (
                  <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--ink-3)" }}>
                    and {toDo.length - COMING_UP} more on the calendar
                  </p>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </ViewTransition>
  );
}

const arrow: React.CSSProperties = { width: 34, height: 34, padding: 0 };
