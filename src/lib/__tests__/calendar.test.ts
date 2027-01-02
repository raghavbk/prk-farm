import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIVITY_CATEGORIES, openFollowUps } from "@/lib/activities";
import {
  activityEntry, addMonths, dueEntry, entriesByDay, moneyEntry, monthWeeks, parseDay, parseMonth, planEntry,
} from "@/lib/calendar";
import { newPlanHref, parsePlanForm, REMIND_OPTIONS } from "@/lib/plans";
import { isWorkflowPath } from "@/lib/workflow";

const groups = { name: "North plot" };

describe("months", () => {
  it("lays out full weeks from Sunday", () => {
    const weeks = monthWeeks("2027-01"); // 1 Jan 2027 is a Friday
    expect(weeks[0][0]).toBe("2026-12-27");
    expect(weeks[0][5]).toBe("2027-01-01");
    expect(weeks.at(-1)!.at(-1)).toBe("2027-02-06");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("handles a month that fills exactly four weeks, and leap years", () => {
    expect(monthWeeks("2026-02")).toHaveLength(4); // starts on a Sunday, 28 days
    expect(monthWeeks("2028-02").flat()).toContain("2028-02-29");
  });

  it("steps across years", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });

  it("ignores bad parameters", () => {
    expect(parseMonth("2027-13")).toBeNull();
    expect(parseMonth(["2027-01"])).toBeNull();
    expect(parseDay("2027-02-30")).toBeNull();
    expect(parseDay("2027-02-28")).toBe("2027-02-28");
  });
});

describe("entries", () => {
  const plan = { id: "p1", group_id: "g1", category: "fertiliser", title: "Urea", planned_on: "2027-01-05", groups };
  const activity = {
    id: "a1", group_id: "g1", category: "pump_set", title: "Serviced", date: "2026-12-01",
    follow_up_on: "2027-01-05", created_at: "2026-12-01T00:00:00Z", groups,
  };

  it("flags a plan overdue only after its day", () => {
    expect(planEntry(plan, "2027-01-05").overdue).toBe(false);
    expect(planEntry(plan, "2027-01-06").overdue).toBe(true);
    expect(planEntry(plan, "2027-01-05").doneHref).toBe("/groups/g1/activities/new?plan=p1");
  });

  it("orders a day: to do, done, then money", () => {
    const money = { id: "e1", group_id: "g1", amount: "42.50", date: "2027-01-05", title: "Diesel", payer: "Kiran", groups };
    const day = entriesByDay([
      moneyEntry({ ...money, is_settlement: false }),
      activityEntry({ ...activity, date: "2027-01-05" }),
      ...openFollowUps([activity], "2027-01-02").map(dueEntry),
      planEntry(plan, "2027-01-02"),
    ]).get("2027-01-05")!;
    expect(day.map((e) => e.kind)).toEqual(["plan", "due", "activity", "expense"]);
    expect(day[3]).toMatchObject({ amount: 42.5, href: "/groups/g1#expense-e1", detail: "Paid by Kiran" });
  });
});

describe("plans", () => {
  const fd = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  const base = { category: "pump_set", title: "", planned_on: "2027-01-05", remind: "3", notes: "" };

  it("parses the form", () => {
    expect(parsePlanForm(fd(base))).toEqual({
      value: { category: "pump_set", title: "Pump set", planned_on: "2027-01-05", notes: null, remind_days_before: 3 },
    });
    expect(parsePlanForm(fd({ ...base, remind: "none" }))).toMatchObject({ value: { remind_days_before: null } });
  });

  it.each([
    [{ category: "party" }, /kind of work/],
    [{ planned_on: "2027-02-30" }, /Date is required/],
    [{ remind: "99" }, /reminded/],
    [{ title: "x".repeat(121) }, /120 characters/],
  ])("rejects %o", (over, msg) => {
    const r = parsePlanForm(fd({ ...base, ...over } as Record<string, string>));
    expect("error" in r && r.error).toMatch(msg);
  });

  it("database allows the same categories and reminder choices", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/016_farm_calendar.sql"), "utf8");
    const inDb = [.../category in \(([\s\S]*?)\)\)/.exec(sql)![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    expect(ACTIVITY_CATEGORIES.map((c) => c.key).sort()).toEqual(inDb);
    expect(Math.max(...REMIND_OPTIONS.map((o) => o.days ?? 0))).toBeLessThanOrEqual(30);
  });

  it("plan forms are group workflows, and need a group", () => {
    expect(isWorkflowPath("/groups/g1/plans/new")).toBe(true);
    expect(isWorkflowPath("/groups/g1/plans/p1/edit")).toBe(true);
    expect(newPlanHref(null)).toBe("/groups");
    expect(newPlanHref("g1", "2027-01-05")).toBe("/groups/g1/plans/new?date=2027-01-05");
  });
});
