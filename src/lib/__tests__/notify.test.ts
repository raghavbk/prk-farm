import { beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingle = vi.fn();
const insert = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }), insert }),
  }),
}));

import { notifyExpenseChange } from "../notify";

const SNAP = {
  id: "e1", group_id: "g1", description: "Diesel", amount: 100, date: "2026-12-01",
  paid_by: "me", created_by: "me", is_settlement: false,
  expense_splits: [{ user_id: "me", share_amount: 50 }, { user_id: "ravi", share_amount: 50 }],
  expense_payers: [],
};
const BASE = { tenantId: "t1", actorId: "me", expenseId: "e1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  maybeSingle.mockResolvedValue({ data: SNAP, error: null });
  insert.mockResolvedValue({ error: null });
});

describe("notifyExpenseChange", () => {
  it("inserts a row per recipient", async () => {
    await notifyExpenseChange({ ...BASE, event: "created" });
    expect(insert).toHaveBeenCalledWith([
      expect.objectContaining({ user_id: "ravi", tenant_id: "t1", actor_id: "me", group_id: "g1", expense_id: "e1" }),
    ]);
  });

  it("doesn't reference a deleted expense", async () => {
    await notifyExpenseChange({ ...BASE, event: "deleted", before: SNAP });
    expect(maybeSingle).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledWith([expect.objectContaining({ type: "expense.deleted", expense_id: null })]);
  });

  it("never throws when the write fails", async () => {
    insert.mockResolvedValue({ error: new Error("no table") });
    await expect(notifyExpenseChange({ ...BASE, event: "created" })).resolves.toBeUndefined();
    insert.mockRejectedValue(new Error("network"));
    await expect(notifyExpenseChange({ ...BASE, event: "created" })).resolves.toBeUndefined();
  });
});
