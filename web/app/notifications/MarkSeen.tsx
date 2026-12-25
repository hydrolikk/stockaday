"use client";

import { useEffect } from "react";
import { badgeSeen } from "@/components/BellBadge";
import { markNoticesSeen } from "./actions";

/** Says that the list up to `through` has been on screen, once it is: a tab opened behind waits. */
export function MarkSeen({ through }: { through: number }) {
  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", look);
      badgeSeen(through);
      markNoticesSeen(through).catch(() => {}); // still new on the next page, then
    };
    document.addEventListener("visibilitychange", look);
    look();
    return () => document.removeEventListener("visibilitychange", look);
  }, [through]);
  return null;
}
