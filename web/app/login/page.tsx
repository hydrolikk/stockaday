import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isDemo } from "@/lib/demo";
import { safeNextPath } from "@/lib/auth";
import { Logo } from "@/components/LogoMark";
import { LoginForm } from "./LoginForm";
import styles from "./login.module.css";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNextPath((await searchParams).next);
  if (isDemo()) redirect(next);
  return (
    <main className={styles.page}>
      <div className={`card ${styles.box}`}>
        <h1 className={styles.title}><Logo className={styles.logo} /></h1>
        <p className="muted">This is a private preview. Enter the password to continue.</p>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
