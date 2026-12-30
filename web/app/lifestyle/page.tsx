import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageLink } from "@/components/PageLink";
import { SectionMenu } from "@/components/SectionMenu";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isDemo } from "@/lib/demo";
import { shelves } from "@/lib/lifestyle";
import { PREVIEW_SMALL, nameInText } from "@/lib/lifestyleRules";
import { ShelfList } from "./ShelfList";
import { Top } from "./Top";
import styles from "./lifestyle.module.css";
import { canonical } from "@/lib/seo";

// The Lifestyle page (SPEC §5.10): a few items of each category, a menu to jump between them and a
// button to each category's own page. Open to everyone, even while the rest of the site needs the
// password, because affiliate programs review it (proxy.ts). Read at request time, so an edit in
// the admin shows at once.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Lifestyle",
  description: "Books, clothing and more, picked by Stock A Day for people who like markets.",
  alternates: canonical("/lifestyle"),
};

export default async function LifestylePage() {
  if (isDemo()) notFound();
  const list = await shelves();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <Top title="Lifestyle" intro="A few things picked for people who like markets." />
        {list.length === 0 && <p className="open-section muted">Picks are coming soon.</p>}
        {list.length > 1 && <SectionMenu sections={list.map((c) => ({ id: `shelf-${c.slug}`, label: c.name }))} />}
        {list.map((c) => (
          <section key={c.slug} id={`shelf-${c.slug}`} className="open-section" aria-labelledby={`title-${c.slug}`}
            data-testid={`lifestyle-${c.slug}`}>
            <h2 id={`title-${c.slug}`} className={`section-title ${styles.sectionTitle}`}>{c.name}</h2>
            {c.intro && <p className={styles.sectionIntro}>{c.intro}</p>}
            <ShelfList shelf={c} preview />
            {c.items.length > PREVIEW_SMALL && (
              <PageLink href={`/lifestyle/${c.slug}`} className={styles.browse} data-testid="browse">
                Browse {nameInText(c.name)}
                <span className={styles.count}>{c.items.length}<span className="visually-hidden"> items</span></span>
              </PageLink>
            )}
          </section>
        ))}
      </main>
      <SiteFooter />
    </>
  );
}
