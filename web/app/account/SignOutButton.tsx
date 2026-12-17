"use client";

import { createAuthClient } from "@neon/auth/next";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton({ fake, className }: { fake: boolean; className?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    if (fake) await fetch("/api/test/sign-out", { method: "POST" });
    else await createAuthClient().signOut();
    router.replace("/");
    router.refresh();
  }
  return (
    <button type="button" onClick={signOut} disabled={pending} className={className}>
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
