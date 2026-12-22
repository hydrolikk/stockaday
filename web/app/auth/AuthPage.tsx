import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { safeNextPath } from "@/lib/auth";
import { fakeAuth, googleSignIn } from "@/lib/session";
import { getViewer } from "@/lib/viewer";
import styles from "../login/login.module.css";
import { AuthForm } from "./AuthForm";
import { GoogleButton } from "./GoogleButton";

export async function AuthPage({ mode, nextParam, notice, error }: {
  mode: "sign-in" | "sign-up"; nextParam?: string; notice?: string; error?: string;
}) {
  const v = await getViewer();
  const next = safeNextPath(nextParam ?? "/account");
  if (!v.accounts) redirect("/");
  if (v.user) redirect(next);
  const google = googleSignIn();
  const other = mode === "sign-in" ? "sign-up" : "sign-in";
  const otherHref = `/auth/${other}${next !== "/account" ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <>
      <SiteHeader />
      <main className="container" style={{ display: "grid", placeItems: "center", padding: "32px 16px" }}>
        <div className={styles.box}>
          <h1 className={`page-title ${styles.title}`}>{mode === "sign-in" ? "Log in" : "Create your account"}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {mode === "sign-in"
              ? "Welcome back."
              : "An account is free. A membership unlocks every stock."}
          </p>
          {notice && <p className={styles.notice} data-testid="flash">{notice}</p>}
          {error && <p role="alert" className={styles.error} style={{ marginTop: 12 }}>{error}</p>}
          {google && (
            <>
              <GoogleButton next={next} fake={fakeAuth()} />
              {mode === "sign-in" && (
                <p className={`muted ${styles.small}`} style={{ margin: "8px 0 0" }}>
                  New here? This creates your account, under
                  the <Link href="/terms">terms</Link> and <Link href="/privacy">privacy policy</Link>.
                </p>
              )}
              <div className={styles.or} role="separator" aria-label="or">or</div>
            </>
          )}
          <AuthForm mode={mode} next={next} fake={fakeAuth()} google={google} />
          {mode === "sign-up" && (
            <p className="muted" style={{ margin: "14px 0 0", fontSize: "0.85rem" }}>
              By creating an account you agree to the <Link href="/terms">terms</Link> and
              the <Link href="/privacy">privacy policy</Link>. Nothing here is investment
              advice: <Link href="/disclaimer">read the disclaimer</Link>.
            </p>
          )}
          <p className="muted" style={{ marginBottom: 0 }}>
            {mode === "sign-in" ? "New here? " : "Already have an account? "}
            <Link href={otherHref}>{mode === "sign-in" ? "Register" : "Log in"}</Link>
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
