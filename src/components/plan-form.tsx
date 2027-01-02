"use client";

import { startTransition, useActionState, useState } from "react";
import { createPlan, deletePlan, updatePlan, type PlanResult } from "@/actions/plan";
import { ACTIVITY_SECTIONS, categoryInfo, type ActivityCategory } from "@/lib/activities";
import { REMIND_OPTIONS } from "@/lib/plans";

type Props = {
  groupId: string;
  /** The planned date to start with. */
  date: string;
  /** Earliest date the picker offers (new plans: today). */
  minDate?: string;
  initial?: {
    id: string;
    category: ActivityCategory;
    title: string;
    notes: string | null;
    remind_days_before: number | null;
  };
  /** Edit mode only: false shows the plan read-only. */
  canEdit?: boolean;
};

// Plan work / Edit plan.
export function PlanForm({ groupId, date, minDate, initial, canEdit = true }: Props) {
  const [state, formAction, pending] = useActionState<PlanResult, FormData>(initial ? updatePlan : createPlan, undefined);
  // Controlled and submitted via onSubmit so a validation error keeps what
  // was typed (see ActivityForm).
  const [f, setF] = useState({
    category: initial?.category ?? "planting",
    title: initial?.title ?? "",
    planned_on: date,
    remind: !initial
      ? "1"
      : (REMIND_OPTIONS.find((o) => o.days === initial.remind_days_before)?.value ?? "1"),
    notes: initial?.notes ?? "",
  });
  const bind = (name: keyof typeof f) => ({
    id: name,
    name,
    value: f[name],
    disabled: !canEdit,
    className: "input-warm",
    onChange: (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [name]: e.target.value })),
  });
  const info = categoryInfo(f.category);

  return (
    <div className="mt-6 space-y-6">
      <form
        className="space-y-5"
        data-guard="plan"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
      >
        <input type="hidden" name="groupId" value={groupId} />
        {initial && <input type="hidden" name="planId" value={initial.id} />}

        <div>
          <label htmlFor="category" className="section-label mb-2 block">
            What kind of work
          </label>
          <select {...bind("category")} required>
            {ACTIVITY_SECTIONS.map((s) => (
              <optgroup key={s.label} label={s.label}>
                {s.categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="title" className="section-label mb-2 block">
            What needs doing
          </label>
          <input {...bind("title")} maxLength={120} placeholder="e.g. Second urea dose, east field" />
          <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 6 }}>
            Optional. Left blank, it&rsquo;s planned as &ldquo;{info.label}&rdquo;.
          </p>
        </div>

        <div>
          <label htmlFor="planned_on" className="section-label mb-2 block">
            Date
          </label>
          <input {...bind("planned_on")} type="date" required min={minDate} />
        </div>

        <div>
          <label htmlFor="remind" className="section-label mb-2 block">
            Reminder
          </label>
          <select {...bind("remind")}>
            {REMIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 6 }}>
            Shows in the bell for everyone in the group, until the work is marked done.
          </p>
        </div>

        <div>
          <label htmlFor="notes" className="section-label mb-2 block">
            Notes (optional)
          </label>
          <textarea
            {...bind("notes")}
            rows={3}
            maxLength={2000}
            placeholder="What to buy, who to call, which rows"
            style={{ height: "auto", paddingTop: 10, paddingBottom: 10 }}
          />
        </div>

        {state?.error && (
          <p role="alert" style={{ fontSize: 13, color: "var(--neg)" }}>
            {state.error}
          </p>
        )}

        {canEdit ? (
          <button type="submit" className={`btn w-full ${initial ? "btn-ghost" : "btn-accent"}`} disabled={pending}>
            {pending ? "Saving…" : initial ? "Save changes" : "Add to calendar"}
          </button>
        ) : (
          <p style={{ fontSize: 13, color: "var(--ink-3)" }}>
            Only the person who planned this, or an admin, can change it. Anyone in the group can mark it done.
          </p>
        )}
      </form>

      {initial && canEdit && <DeletePlan groupId={groupId} planId={initial.id} />}
    </div>
  );
}

function DeletePlan({ groupId, planId }: { groupId: string; planId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<PlanResult, FormData>(deletePlan, undefined);

  if (!confirming) {
    return (
      <button type="button" className="btn btn-danger w-full" onClick={() => setConfirming(true)}>
        Delete plan
      </button>
    );
  }
  return (
    <form
      action={action}
      role="alertdialog"
      aria-labelledby="delete-plan-title"
      className="rounded-xl border border-danger/20 bg-danger-wash px-4 py-4 space-y-3"
    >
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="planId" value={planId} />
      <p id="delete-plan-title" className="text-[14px] font-medium text-ink">
        Delete this plan and its reminders for everyone?
      </p>
      {state?.error && (
        <p role="alert" style={{ fontSize: 13, color: "var(--neg)" }}>
          {state.error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-danger" disabled={pending}>
          {pending ? "Deleting…" : "Delete"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} autoFocus>
          Cancel
        </button>
      </div>
    </form>
  );
}
