"use client";

import Link from "next/link";
import { startTransition, useEffect, useId, useRef, useState } from "react";
import { markNotificationsRead } from "@/actions/notifications";
import { I } from "@/components/ui/icons";
import { formatUpdatedAt } from "@/lib/format";
import type { ActivityNotification } from "@/lib/notifications";

export type NotificationItem = { id: string; text: string; href: string; action: string };

export type NotificationsButtonProps = {
  /** Things to act on (pending invitations). Always count as new. */
  items: NotificationItem[];
  /** Latest expense and settlement activity, newest first. */
  notifications?: ActivityNotification[];
  /** All unread, including any older than the listed ones. */
  unreadCount?: number;
};

// The bell: pending invitations to other tenants, then activity by other
// members. Opening a notification (or "Mark all read") marks it read; just
// opening the panel doesn't. Escape or a click outside closes it; Escape
// returns focus to the bell.
export function NotificationsButton({ items, notifications = [], unreadCount = 0 }: NotificationsButtonProps) {
  const [open, setOpen] = useState(false);
  // Shown as read straight away, until the refreshed props say so too.
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (refocus: boolean) => {
      setOpen(false);
      if (refocus) buttonRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const markRead = (ids: string[], target: { id: string } | { through: string }) => {
    setReadIds((prev) => new Set([...prev, ...ids]));
    startTransition(async () => {
      const ok = await markNotificationsRead(target).then(
        (r) => !r.error,
        () => false,
      );
      if (ok) return;
      setReadIds((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    });
  };

  const isUnread = (n: ActivityNotification) => !n.read && !readIds.has(n.id);
  const justRead = notifications.filter((n) => !n.read && readIds.has(n.id)).length;
  const unread = Math.max(0, unreadCount - justRead);
  const count = items.length + unread;

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost"
        style={{ width: 40, padding: 0, position: "relative" }}
        aria-label={count ? `Notifications (${count} new)` : "Notifications"}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <I.bell size={16} />
        {count > 0 && (
          <span
            aria-hidden
            style={{
              position: "absolute",
              top: 6,
              right: 7,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: "var(--accent)",
            }}
          />
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          className="card"
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 8px)",
            width: "min(340px, calc(100vw - 32px))",
            maxHeight: "min(480px, 65vh)",
            overflowY: "auto",
            padding: 14,
            zIndex: 40,
            boxShadow: "var(--shadow-md)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div className="eyebrow">Notifications</div>
            {unread > 0 && notifications.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => markRead(notifications.map((n) => n.id), { through: notifications[0].createdAt })}
              >
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 && notifications.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--ink-3)" }}>You&rsquo;re all caught up.</p>
          )}
          {items.length > 0 && (
            <ul style={{ listStyle: "none", margin: "0 0 10px", padding: 0, display: "grid", gap: 10 }}>
              {items.map((n) => (
                <li key={n.id} style={{ fontSize: 13, color: "var(--ink-2)" }}>
                  <div style={{ marginBottom: 6 }}>{n.text}</div>
                  <Link href={n.href} className="btn btn-accent" style={{ height: 30, fontSize: 12 }}>
                    {n.action}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {notifications.length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {notifications.map((n) => {
                const fresh = isUnread(n);
                return (
                  <li key={n.id} style={{ borderTop: "1px solid var(--rule)" }}>
                    <Link
                      href={n.href}
                      onClick={() => {
                        setOpen(false);
                        if (fresh) markRead([n.id], { id: n.id });
                      }}
                      style={{ display: "flex", gap: 10, padding: "10px 0", textDecoration: "none", color: "inherit" }}
                    >
                      <span
                        aria-hidden
                        style={{
                          width: 7,
                          height: 7,
                          marginTop: 6,
                          flexShrink: 0,
                          borderRadius: "50%",
                          background: fresh ? "var(--accent)" : "transparent",
                        }}
                      />
                      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                        <span
                          style={{
                            display: "block",
                            fontSize: 13,
                            fontWeight: fresh ? 500 : 400,
                            color: fresh ? "var(--ink)" : "var(--ink-2)",
                          }}
                        >
                          {fresh && <span className="sr-only">Unread: </span>}
                          {n.text}
                        </span>
                        <span style={{ display: "block", marginTop: 2, fontSize: 11, color: "var(--ink-3)" }}>
                          {n.groupName ? `${n.groupName} · ` : ""}
                          {formatUpdatedAt(n.createdAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
