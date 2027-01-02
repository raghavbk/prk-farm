// In-app notifications: types, who gets one, and how it reads. Pure, so it's
// shared by the writer (lib/notify.ts), the reader
// (lib/notifications-server.ts) and tests.
import { calendarDayHref } from "@/lib/calendar";
import { expenseHref } from "@/lib/expense-links";
import { formatCalendarDate, formatInr } from "@/lib/format";
import { toPaise } from "@/lib/money";
import { payersOf } from "@/lib/payers";
import { addDaysYmd } from "@/lib/timezone";

export type NotificationEvent = "created" | "updated" | "deleted";
export type NotificationType =
  | "expense.created"
  | "expense.updated"
  | "expense.deleted"
  | "settlement.recorded"
  | "settlement.updated"
  | "settlement.deleted";

/** Calendar reminders, written by sync_my_reminders() (migration 016). */
export type ReminderType = "reminder.plan" | "reminder.follow_up";
export type ReminderData = { title: string; dueOn: string };

/** Display snapshot stored in notifications.data. */
export type NotificationData = {
  description?: string;
  amount: number;
  /** Set when an edit changed the amount. */
  previousAmount?: number;
  /** The recipient's share, when they have one. */
  share?: number;
  /** Settlements: who paid whom. */
  fromId?: string;
  toId?: string;
};

export type NotificationRow = {
  id: string;
  group_id: string;
  expense_id: string | null;
  created_at: string;
  read_at: string | null;
} & ({ type: NotificationType; data: NotificationData } | { type: ReminderType; data: ReminderData });

/** What the bell renders. */
export type ActivityNotification = {
  id: string;
  text: string;
  groupName: string;
  href: string;
  createdAt: string;
  read: boolean;
};

export type ExpenseSnapshot = {
  id: string;
  group_id: string;
  description: string;
  amount: number | string;
  date: string;
  paid_by: string;
  created_by: string;
  is_settlement: boolean | null;
  expense_splits: { user_id: string; share_amount: number | string }[] | null;
  expense_payers: { user_id: string; amount: number | string }[] | null;
};

function participants(e: ExpenseSnapshot): string[] {
  return [e.created_by, ...payersOf(e).map((p) => p.user_id), ...(e.expense_splits ?? []).map((s) => s.user_id)];
}

/** Everything a recipient would care about, in a comparable form. */
function fingerprint(e: ExpenseSnapshot): string {
  const payers = payersOf(e).map((p) => `${p.user_id}:${p.paidPaise}`).sort();
  const splits = (e.expense_splits ?? []).map((s) => `${s.user_id}:${toPaise(s.share_amount)}`).sort();
  return JSON.stringify([e.description, toPaise(e.amount), e.date, payers, splits]);
}

/**
 * The notifications for one change: everyone who paid, has a share or logged
 * the expense (before or after the change), except the person who made it.
 * Edits that change nothing a recipient would see (e.g. only tags) yield none.
 */
export function buildNotifications(params: {
  event: NotificationEvent;
  actorId: string;
  before: ExpenseSnapshot | null;
  after: ExpenseSnapshot | null;
}): { user_id: string; type: NotificationType; data: NotificationData }[] {
  const { event, actorId, before, after } = params;
  const current = after ?? before;
  if (!current) return [];
  if (event === "updated" && before && after && fingerprint(before) === fingerprint(after)) return [];

  const settlement = current.is_settlement === true;
  const type = (settlement
    ? `settlement.${event === "created" ? "recorded" : event}`
    : `expense.${event}`) as NotificationType;

  const base: NotificationData = { amount: Number(current.amount) };
  if (settlement) {
    // The stored description holds raw member ids (lib/settlement-label).
    base.fromId = current.paid_by;
    base.toId = current.expense_splits?.[0]?.user_id;
  } else {
    base.description = current.description;
  }
  if (before && after && toPaise(before.amount) !== toPaise(after.amount)) {
    base.previousAmount = Number(before.amount);
  }

  const recipients = new Set([...(before ? participants(before) : []), ...(after ? participants(after) : [])]);
  recipients.delete(actorId);
  return [...recipients].map((user_id) => {
    const share = settlement ? undefined : current.expense_splits?.find((s) => s.user_id === user_id)?.share_amount;
    return { user_id, type, data: share === undefined ? base : { ...base, share: Number(share) } };
  });
}

/** Whole rupees when exact, paise otherwise. */
function rupees(amount: number): string {
  return formatInr(amount, { decimals: toPaise(amount) % 100 === 0 ? 0 : 2 });
}

/** One-line text as shown to `viewerId`. `nameOf` resolves member ids. */
export function notificationText(
  n: { type: NotificationType; data: NotificationData },
  actorName: string,
  viewerId: string,
  nameOf: (id: string) => string,
): string {
  const { description, amount, previousAmount, share, fromId, toId } = n.data;
  const was = previousAmount === undefined ? "" : ` (was ${rupees(previousAmount)})`;
  const yours = share === undefined ? "" : ` Your share: ${rupees(share)}.`;
  const who = (id: string | undefined) => (!id ? "someone" : id === viewerId ? "you" : nameOf(id));
  const payment = `a ${rupees(amount)} payment${was} from ${who(fromId)} to ${who(toId)}`;
  switch (n.type) {
    case "expense.created":
      return `${actorName} added “${description}” for ${rupees(amount)}.${yours}`;
    case "expense.updated":
      return `${actorName} updated “${description}”: ${rupees(amount)}${was}.${yours}`;
    case "expense.deleted":
      return `${actorName} deleted “${description}” (${rupees(amount)}).`;
    case "settlement.recorded":
      return `${actorName} recorded ${payment}.`;
    case "settlement.updated":
      return `${actorName} updated ${payment}.`;
    case "settlement.deleted":
      return `${actorName} deleted ${payment}.`;
  }
}

/** "Due tomorrow: Second urea dose", relative to the viewer's today. */
export function reminderText({ title, dueOn }: ReminderData, today: string): string {
  const date = formatCalendarDate(dueOn, { day: "numeric", month: "short" });
  if (dueOn < today) return `Overdue since ${date}: ${title}`;
  if (dueOn === today) return `Due today: ${title}`;
  if (dueOn === addDaysYmd(today, 1)) return `Due tomorrow: ${title}`;
  return `Due ${date}: ${title}`;
}

export function isReminder<T extends { type: string }>(n: T): n is Extract<T, { type: ReminderType }> {
  return n.type === "reminder.plan" || n.type === "reminder.follow_up";
}

export function notificationHref(n: NotificationRow): string {
  if (isReminder(n)) return calendarDayHref(n.data.dueOn);
  return n.expense_id ? expenseHref(n.group_id, n.expense_id) : `/groups/${encodeURIComponent(n.group_id)}`;
}
