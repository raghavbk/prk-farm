import Link from "next/link";
import { I } from "@/components/ui/icons";
import type { CalendarEntry } from "@/lib/calendar";
import { formatCalendarDate, formatInr } from "@/lib/format";
import { isSpend, totalSpent } from "@/lib/spend";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MAX_CHIPS = 3;

const isMoney = (e: CalendarEntry) => e.kind === "expense" || e.kind === "settlement";
const isToDo = (e: CalendarEntry) => e.kind === "plan" || e.kind === "due";

function colour(e: CalendarEntry): string {
  if (e.overdue) return "var(--neg)";
  if (isMoney(e) || e.hue === null) return "var(--ink-4)";
  return `oklch(0.65 0.13 ${e.hue})`;
}

type GridProps = {
  month: string;
  weeks: string[][];
  byDay: ReadonlyMap<string, CalendarEntry[]>;
  today: string;
  selected: string | null;
  dayHref: (day: string) => string;
};

// Month grid. Each day links to its details below. Wide screens show entry
// titles; phones show a dot per entry.
export function MonthGrid({ month, weeks, byDay, today, selected, dayHref }: GridProps) {
  return (
    <table
      className="card"
      style={{ width: "100%", tableLayout: "fixed", borderCollapse: "separate", borderSpacing: 0, overflow: "hidden" }}
    >
      <caption className="sr-only">{formatCalendarDate(`${month}-01`, { month: "long", year: "numeric" })}</caption>
      <thead>
        <tr>
          {WEEKDAYS.map((d) => (
            <th key={d} scope="col" className="eyebrow" style={{ padding: "10px 0", textAlign: "center" }}>
              <abbr title={d} style={{ textDecoration: "none" }}>
                {d.slice(0, 3)}
              </abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day, i) => (
              <td
                key={day}
                style={{
                  padding: 0,
                  verticalAlign: "top",
                  // Lets the link fill the cell.
                  height: 1,
                  borderTop: "1px solid var(--rule)",
                  borderLeft: i === 0 ? undefined : "1px solid var(--rule)",
                }}
              >
                <DayCell
                  day={day}
                  entries={byDay.get(day) ?? []}
                  outside={!day.startsWith(month)}
                  isToday={day === today}
                  isSelected={day === selected}
                  href={dayHref(day)}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DayCell({
  day,
  entries,
  outside,
  isToday,
  isSelected,
  href,
}: {
  day: string;
  entries: CalendarEntry[];
  outside: boolean;
  isToday: boolean;
  isSelected: boolean;
  href: string;
}) {
  const work = entries.filter((e) => !isMoney(e));
  const money = entries.filter(isMoney);
  const spent = totalSpent(money.map((e) => ({ amount: e.amount ?? 0, is_settlement: e.kind === "settlement" })));
  const overdue = entries.filter((e) => e.overdue).length;
  const label = [
    formatCalendarDate(day, { day: "numeric", month: "long", year: "numeric" }),
    isToday ? "today" : "",
    entries.length === 0 ? "nothing" : `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`,
    overdue ? `${overdue} overdue` : "",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      aria-current={isSelected ? "date" : undefined}
      className="min-h-[58px] md:min-h-[104px]"
      style={{
        display: "block",
        height: "100%",
        padding: 6,
        textDecoration: "none",
        color: "inherit",
        background: isSelected ? "var(--accent-wash)" : undefined,
        boxShadow: isSelected ? "inset 0 0 0 2px var(--accent)" : undefined,
      }}
    >
      <span
        className="mono tnum"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 24,
          height: 24,
          borderRadius: "50%",
          fontSize: 12,
          fontWeight: isToday ? 600 : 400,
          background: isToday ? "var(--accent)" : undefined,
          color: isToday ? "var(--accent-ink)" : outside ? "var(--ink-4)" : "var(--ink)",
          opacity: outside && !isToday ? 0.7 : 1,
        }}
      >
        {Number(day.slice(8))}
      </span>

      {/* Phones: a dot per entry. */}
      <span className="flex md:hidden" style={{ gap: 3, marginTop: 4, flexWrap: "wrap" }}>
        {entries.slice(0, 6).map((e) => (
          <Marker key={e.id} entry={e} />
        ))}
      </span>

      {/* Wider screens: titles, then the day's spend. */}
      <span className="hidden md:block" style={{ marginTop: 4 }}>
        {work.slice(0, MAX_CHIPS).map((e) => (
          <span key={e.id} style={chip}>
            <Marker entry={e} />
            <span style={{ ...ellipsis, color: e.overdue ? "var(--neg)" : "var(--ink)" }}>{e.title}</span>
          </span>
        ))}
        {work.length > MAX_CHIPS && <span style={{ ...chip, color: "var(--ink-3)" }}>+{work.length - MAX_CHIPS} more</span>}
        {money.length > 0 && (
          <span className="mono tnum" style={{ ...chip, color: "var(--ink-3)" }}>
            <span style={ellipsis}>{money.some((e) => isSpend({ is_settlement: e.kind === "settlement" })) ? formatInr(spent) : "Settlement"}</span>
          </span>
        )}
      </span>
    </Link>
  );
}

const ellipsis: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };
const chip: React.CSSProperties = { display: "flex", alignItems: "center", gap: 5, fontSize: 11, lineHeight: 1.6 };

/** Ring = still to do; filled dot = done; square = money. */
function Marker({ entry }: { entry: CalendarEntry }) {
  const c = colour(entry);
  return (
    <span
      aria-hidden
      style={{
        width: 8,
        height: 8,
        flexShrink: 0,
        borderRadius: isMoney(entry) ? 2 : "50%",
        border: `2px solid ${c}`,
        background: isToDo(entry) ? "transparent" : c,
      }}
    />
  );
}

const KIND_LABEL: Record<CalendarEntry["kind"], string> = {
  plan: "Planned",
  due: "Next due",
  activity: "Done",
  expense: "Expense",
  settlement: "Settlement",
};

/** Entries as rows, each opening its own page; open work can be marked done. */
export function EntryList({ entries, today, withDate = false }: { entries: CalendarEntry[]; today: string; withDate?: boolean }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {entries.map((e, i) => (
        <li
          key={e.id}
          style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: i ? "1px solid var(--rule)" : undefined }}
        >
          <Marker entry={e} />
          <Link href={e.href} style={{ flex: 1, minWidth: 0, textDecoration: "none", color: "inherit" }}>
            <span style={{ ...ellipsis, display: "block", fontSize: 13, color: "var(--ink)" }}>{e.title}</span>
            <span style={{ display: "block", fontSize: 11, color: "var(--ink-3)", marginTop: 2 }}>
              <span style={{ color: e.overdue ? "var(--neg)" : undefined }}>
                {e.overdue ? "Overdue" : withDate && e.date === today ? "Today" : KIND_LABEL[e.kind]}
              </span>
              {withDate && ` · ${formatCalendarDate(e.date, { weekday: "short", day: "numeric", month: "short" })}`}
              {e.kind !== "settlement" && ` · ${e.detail}`}
              {e.groupName && ` · ${e.groupName}`}
            </span>
          </Link>
          {e.amount !== undefined && (
            <span className="serif tnum" style={{ fontSize: 16, color: "var(--ink)" }}>
              {formatInr(e.amount)}
            </span>
          )}
          {e.doneHref && (
            <Link
              href={e.doneHref}
              className="btn btn-ghost"
              aria-label={`Mark done: ${e.title}`}
              style={{ height: 32, fontSize: 12, flexShrink: 0 }}
            >
              <I.check size={13} /> Done
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
