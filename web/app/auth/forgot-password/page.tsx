import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { fakeAuth } from "@/lib/session";
import { getViewer } from "@/lib/viewer";
import styles from "../../login/login.module.css";
import { ResetForm } from "./ResetForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reset your password" };

export default async function Page() {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  if (v.user) redirect("/account");
  return (
    <>
      <SiteHeader />
      <main className="container" style={{ display: "grid", placeItems: "center", padding: "32px 16px" }}>
        <div className={styles.box}>
          <h1 className={`page-title ${styles.title}`}>Reset your password</h1>
          <p className="muted" style={{ margin: 0 }}>We will email you a code to choose a new one.</p>
          <ResetForm fake={fakeAuth()} neon={process.env.NEON_AUTH_BASE_URL ?? null} />
          <p className="muted" style={{ marginBottom: 0 }}>
            Remembered it? <Link href="/auth/sign-in">Log in</Link>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
