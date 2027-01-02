import { beforeEach, describe, expect, it, vi } from "vitest";

const ctxMock = vi.fn();
vi.mock("@/lib/group-action-context", () => ({ groupContext: () => ctxMock() }));
vi.mock("@/lib/audit", () => ({ logAction: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((p: string) => {
    throw new Error(`NEXT_REDIRECT:${p}`);
  }),
}));

// Records writes per client; reads resolve to the table's canned row.
let rows: Record<string, unknown>;
const writes: { as: string; table: string; op: string; value?: unknown }[] = [];
function client(as: string) {
  return {
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is"]) c[m] = () => c;
      for (const op of ["insert", "update", "delete"]) {
        c[op] = (value?: unknown) => {
          writes.push({ as, table, op, value });
          return c;
        };
      }
      c.maybeSingle = async () => ({ data: rows[table] ?? null, error: null });
      c.single = async () => ({ data: { id: "new" }, error: null });
      c.then = (resolve: (r: unknown) => unknown) => resolve({ data: null, error: null });
      return c;
    },
  };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client("user") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client("admin") }));

import { createActivity } from "../activity";
import { createPlan, deletePlan, updatePlan } from "../plan";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const PLAN = { groupId: "g1", planId: "p1", category: "weeding", title: "Weed", planned_on: "2027-01-05", remind: "1", notes: "" };
const ACTIVITY = { groupId: "g1", planId: "p1", category: "weeding", title: "Weed", date: "2027-01-05" };

beforeEach(() => {
  writes.length = 0;
  ctxMock.mockResolvedValue({ userId: "me", tenantId: "t1", groupId: "g1", isAdmin: false, isMember: true });
  rows = { farm_plans: { id: "p1", group_id: "g1", planned_on: "2027-01-05", created_by: "me", done_at: null } };
});

describe("plans", () => {
  it("creates as the user and opens the day", async () => {
    await expect(createPlan(undefined, fd(PLAN))).rejects.toThrow("NEXT_REDIRECT:/calendar?day=2027-01-05");
    expect(writes).toEqual([
      { as: "user", table: "farm_plans", op: "insert", value: expect.objectContaining({ created_by: "me", group_id: "g1", remind_days_before: 1 }) },
    ]);
  });

  it("only the creator or an admin can edit or delete", async () => {
    rows.farm_plans = { ...(rows.farm_plans as object), created_by: "kiran" };
    expect((await updatePlan(undefined, fd(PLAN)))?.error).toMatch(/Only the person/);
    expect((await deletePlan(undefined, fd(PLAN)))?.error).toMatch(/Only the person/);
    expect(writes).toEqual([]);
  });

  it("rejects a plan from another group", async () => {
    rows.farm_plans = { ...(rows.farm_plans as object), group_id: "g2" };
    expect(await deletePlan(undefined, fd(PLAN))).toEqual({ error: "Plan not found" });
  });
});

describe("marking a plan done", () => {
  it("logs the activity and closes the plan, for any member", async () => {
    rows.farm_plans = { ...(rows.farm_plans as object), created_by: "kiran" };
    await expect(createActivity(undefined, fd(ACTIVITY))).rejects.toThrow("NEXT_REDIRECT");
    expect(writes.map((w) => `${w.as} ${w.op} ${w.table}`)).toEqual(["user insert farm_activities", "admin update farm_plans"]);
    expect(writes[1].value).toEqual({ done_at: expect.any(String), activity_id: "new" });
  });

  it("doesn't log it twice", async () => {
    rows.farm_plans = { ...(rows.farm_plans as object), done_at: "2027-01-05T00:00:00Z" };
    expect((await createActivity(undefined, fd(ACTIVITY)))?.error).toMatch(/already marked/);
    expect(writes).toEqual([]);
  });
});
