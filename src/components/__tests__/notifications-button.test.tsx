import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const markRead = vi.fn();
vi.mock("@/actions/notifications", () => ({ markNotificationsRead: (t: unknown) => markRead(t) }));

import { NotificationsButton } from "../notifications-button";

afterEach(cleanup);

describe("NotificationsButton", () => {
  it("opens a panel with an empty state", () => {
    render(<NotificationsButton items={[]} />);
    const bell = screen.getByRole("button", { name: "Notifications" });
    expect(bell.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(bell);
    expect(screen.getByRole("dialog", { name: "Notifications" }).textContent).toMatch(/all caught up/);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(bell);
  });

  it("lists pending invitations with their action", () => {
    render(
      <NotificationsButton
        items={[{ id: "i1", text: "You've been invited to join Hill Farm.", href: "/auth/accept-invite?token=t", action: "Accept Hill Farm" }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Notifications (1 new)" }));
    expect(screen.getByRole("link", { name: "Accept Hill Farm" }).getAttribute("href")).toBe("/auth/accept-invite?token=t");
  });
});

describe("activity notifications", () => {
  const row = (id: string, read = false) => ({
    id,
    text: `Kiran added ${id}`,
    groupName: "North plot",
    href: `/groups/g1#expense-${id}`,
    createdAt: `2026-12-0${id.slice(1)}T10:00:00+00:00`,
    read,
  });
  const rows = [row("n3"), row("n2"), row("n1", true)];
  beforeEach(() => {
    markRead.mockReset().mockResolvedValue({});
  });

  it("counts unread, and marks one read when opened", () => {
    render(<NotificationsButton items={[]} notifications={rows} unreadCount={2} />);
    fireEvent.click(screen.getByRole("button", { name: "Notifications (2 new)" }));
    expect(markRead).not.toHaveBeenCalled();
    const link = screen.getByRole("link", { name: /Kiran added n3/ });
    expect(link.getAttribute("href")).toBe("/groups/g1#expense-n3");
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(markRead).toHaveBeenCalledWith({ id: "n3" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Notifications (1 new)" })).toBeTruthy();
  });

  it("marks all read up to the newest one shown", () => {
    render(<NotificationsButton items={[]} notifications={rows} unreadCount={2} />);
    fireEvent.click(screen.getByRole("button", { name: "Notifications (2 new)" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(markRead).toHaveBeenCalledWith({ through: rows[0].createdAt });
    expect(screen.getByRole("button", { name: "Notifications" })).toBeTruthy();
  });

  it("shows them as unread again if saving fails", async () => {
    markRead.mockResolvedValue({ error: "nope" });
    render(<NotificationsButton items={[]} notifications={rows} unreadCount={2} />);
    fireEvent.click(screen.getByRole("button", { name: "Notifications (2 new)" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Notifications (2 new)" })).toBeTruthy());
  });
});
