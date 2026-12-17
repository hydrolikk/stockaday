import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { formatDate } from "@/lib/format";
import { LEGAL_UPDATED, legalInfo } from "@/lib/legal";
import styles from "./LegalPage.module.css";

// The frame shared by the terms, privacy policy and disclaimer (SPEC §5.8).
export function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="container">
        <article className={`card section ${styles.body}`}>
          <h1 className={styles.heading}>{title}</h1>
          <p className="muted" style={{ marginTop: 0 }}>Last updated {formatDate(LEGAL_UPDATED)}</p>
          <div className={styles.intro}>{intro}</div>
          {children}
          <nav className={styles.related} aria-label="Legal pages">
            <Link href="/disclaimer">Not investment advice</Link>
            <Link href="/terms">Terms of use</Link>
            <Link href="/privacy">Privacy policy</Link>
          </nav>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}

export function Contact() {
  const { contact } = legalInfo();
  return contact ? <a href={`mailto:${contact}`}>{contact}</a> : <>the contact address on this site</>;
}
