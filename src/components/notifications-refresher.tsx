"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isWorkflowPath } from "@/lib/workflow";

const MIN_INTERVAL_MS = 60_000;

// Picks up new notifications when the user comes back to the app: refreshes
// server data when the tab becomes visible, at most once a minute. Never on
// form screens, where data shouldn't change under the user.
export function NotificationsRefresher() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const lastRef = useRef(0);

  useEffect(() => {
    lastRef.current ||= Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || isWorkflowPath(pathname)) return;
      if (Date.now() - lastRef.current < MIN_INTERVAL_MS) return;
      lastRef.current = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router, pathname]);

  return null;
}
