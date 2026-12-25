"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/authClient";

export function SignOutButton({ fake, className, label = "Sign out", to = "/" }: {
  fake: boolean; className?: string; label?: string; to?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    if (fake) await fetch("/api/test/sign-out", { method: "POST" });
    else await authClient().signOut();
    router.replace(to);
    router.refresh();
  }
  return (
    <button type="button" onClick={signOut} disabled={pending} className={className}>
      {pending ? "Signing out…" : label}
    </button>
  );
}
