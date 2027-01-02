import { describe, expect, it } from "vitest";
import {
  buildNotifications,
  notificationHref,
  notificationText,
  reminderText,
  type ExpenseSnapshot,
} from "../notifications";

const expense = (over: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot => ({
  id: "e1",
  group_id: "g1",
  description: "Diesel",
  amount: 1200,
  date: "2026-12-01",
  paid_by: "kiran",
  created_by: "kiran",
  is_settlement: false,
  expense_splits: [
    { user_id: "kiran", share_amount: 900 },
    { user_id: "ravi", share_amount: 300 },
  ],
  expense_payers: [],
  ...over,
});
const settlement = (over: Partial<ExpenseSnapshot> = {}) =>
  expense({
    is_settlement: true,
    description: "Settlement from ravi to kiran",
    amount: 500,
    paid_by: "ravi",
    created_by: "ravi",
    expense_splits: [{ user_id: "kiran", share_amount: 500 }],
    ...over,
  });
const nameOf = (id: string) => ({ kiran: "Kiran", ravi: "Ravi" })[id] ?? "?";

describe("buildNotifications", () => {
  it("tells everyone involved except the person who did it", () => {
    const rows = buildNotifications({
      event: "created",
      actorId: "kiran",
      before: null,
      after: expense({ expense_payers: [{ user_id: "kiran", amount: 700 }, { user_id: "asha", amount: 500 }] }),
    });
    expect(rows).toEqual([
      { user_id: "asha", type: "expense.created", data: { amount: 1200, description: "Diesel" } },
      { user_id: "ravi", type: "expense.created", data: { amount: 1200, description: "Diesel", share: 300 } },
    ]);
  });

  it("tells the creator when an admin deletes their expense", () => {
    const rows = buildNotifications({
      event: "deleted",
      actorId: "admin",
      before: expense({ created_by: "asha" }),
      after: null,
    });
    expect(rows.map((r) => r.user_id).sort()).toEqual(["asha", "kiran", "ravi"]);
    expect(rows[0].type).toBe("expense.deleted");
  });

  it("includes people an edit removed, and the previous amount", () => {
    const rows = buildNotifications({
      event: "updated",
      actorId: "kiran",
      before: expense(),
      after: expense({ amount: 1500, expense_splits: [{ user_id: "kiran", share_amount: 1500 }] }),
    });
    expect(rows).toEqual([
      { user_id: "ravi", type: "expense.updated", data: { amount: 1500, description: "Diesel", previousAmount: 1200 } },
    ]);
  });

  it("stays quiet when an edit changes nothing visible", () => {
    const after = expense({ amount: "1200.00", expense_splits: [...expense().expense_splits!].reverse() });
    expect(buildNotifications({ event: "updated", actorId: "kiran", before: expense(), after })).toEqual([]);
  });

  it("stores who paid whom for settlements, not the raw-id description", () => {
    expect(buildNotifications({ event: "created", actorId: "ravi", before: null, after: settlement() })).toEqual([
      { user_id: "kiran", type: "settlement.recorded", data: { amount: 500, fromId: "ravi", toId: "kiran" } },
    ]);
  });
});

describe("notificationText", () => {
  it("describes expenses", () => {
    const data = { description: "Diesel", amount: 1200, share: 300.5 };
    expect(notificationText({ type: "expense.created", data }, "Kiran", "ravi", nameOf)).toBe(
      "Kiran added “Diesel” for ₹1,200. Your share: ₹300.50.",
    );
    expect(
      notificationText({ type: "expense.updated", data: { ...data, previousAmount: 1000 } }, "Kiran", "ravi", nameOf),
    ).toBe("Kiran updated “Diesel”: ₹1,200 (was ₹1,000). Your share: ₹300.50.");
    expect(notificationText({ type: "expense.deleted", data }, "Kiran", "ravi", nameOf)).toBe(
      "Kiran deleted “Diesel” (₹1,200).",
    );
  });

  it("says “you” for the viewer in settlements", () => {
    const n = { type: "settlement.recorded" as const, data: { amount: 500, fromId: "ravi", toId: "kiran" } };
    expect(notificationText(n, "Ravi", "kiran", nameOf)).toBe("Ravi recorded a ₹500 payment from Ravi to you.");
    expect(notificationText(n, "Kiran", "ravi", nameOf)).toBe("Kiran recorded a ₹500 payment from you to Kiran.");
  });
});

describe("notificationHref", () => {
  const row = { id: "n1", group_id: "g1", created_at: "", read_at: null };
  const expenseRow = { ...row, type: "expense.created" as const, data: { amount: 1 } };
  it("links to the expense, or the group once it's deleted", () => {
    expect(notificationHref({ ...expenseRow, expense_id: "e1" })).toBe("/groups/g1#expense-e1");
    expect(notificationHref({ ...expenseRow, expense_id: null })).toBe("/groups/g1");
  });

  it("links reminders to their day on the calendar", () => {
    const data = { title: "Urea", dueOn: "2027-01-05" };
    expect(notificationHref({ ...row, expense_id: null, type: "reminder.plan", data })).toBe("/calendar?day=2027-01-05");
  });
});

describe("reminderText", () => {
  it("is relative to the viewer's today", () => {
    const r = { title: "Urea", dueOn: "2027-01-05" };
    expect(reminderText(r, "2027-01-01")).toBe("Due 5 Jan: Urea");
    expect(reminderText(r, "2027-01-04")).toBe("Due tomorrow: Urea");
    expect(reminderText(r, "2027-01-05")).toBe("Due today: Urea");
    expect(reminderText(r, "2027-01-08")).toBe("Overdue since 5 Jan: Urea");
  });
});
