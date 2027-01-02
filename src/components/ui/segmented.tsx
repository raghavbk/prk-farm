import Link from "next/link";

/** A row of filter links with the current one highlighted (Timeline, Calendar). */
export function Segmented({
  label,
  options,
  current,
}: {
  label: string;
  options: { key: string; label: string; href: string }[];
  current: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      style={{
        display: "flex",
        gap: 2,
        padding: 3,
        borderRadius: 999,
        background: "var(--surface-2)",
        border: "1px solid var(--rule)",
        flexWrap: "wrap",
        maxWidth: "100%",
      }}
    >
      {options.map((o) => {
        const on = o.key === current;
        return (
          <Link
            key={o.key || "all"}
            href={o.href}
            aria-current={on ? "page" : undefined}
            style={{
              padding: "5px 12px",
              borderRadius: 999,
              fontSize: 11,
              fontFamily: "var(--font-mono)",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              textDecoration: "none",
              fontWeight: on ? 600 : 400,
              background: on ? "var(--accent)" : "transparent",
              color: on ? "var(--accent-ink)" : "var(--ink-3)",
              whiteSpace: "nowrap",
            }}
          >
            {o.label}
          </Link>
        );
      })}
    </div>
  );
}
