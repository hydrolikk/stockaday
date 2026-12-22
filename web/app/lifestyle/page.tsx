import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { affiliateIds, affiliateUrl, shopName } from "@/lib/affiliate";
import { coverUrl } from "@/lib/covers";
import { isDemo } from "@/lib/demo";
import { CATEGORIES, CATEGORY_LABELS, type LifestyleItem, visibleItems } from "@/lib/lifestyle";
import { ItemImage } from "./ItemImage";
import styles from "./lifestyle.module.css";

// The Lifestyle page (SPEC §5.10): curated books, vests and flights with affiliate links. Open to
// everyone, even while the rest of the site needs the password, because affiliate programs
// review it (proxy.ts). Read at request time, so an edit in the admin shows at once.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Lifestyle",
  description: "Books, vests and flights picked by Stock A Day.",
};

export default async function LifestylePage() {
  if (isDemo()) notFound();
  const ids = affiliateIds();
  const items = (await visibleItems())
    .map((i) => ({ ...i, href: affiliateUrl(i.url, ids) }))
    .filter((i): i is LifestyleItem & { href: string } => i.href !== null);
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <h1 className="page-title">Lifestyle</h1>
          <p className="page-intro">A few things picked for people who like markets: what to read, what to wear, where to go.</p>
          <p className={styles.disclosure} data-testid="affiliate-disclosure">
            Some links on this page are affiliate links: if you buy through them, Stock A Day may earn a
            commission, at no extra cost to you. As an Amazon Associate I earn from qualifying purchases.
            Prices and availability are set by each shop.
          </p>
          {items.length === 0 && <p className="open-section muted">Picks are coming soon.</p>}
          {CATEGORIES.map((c) => {
            const list = items.filter((i) => i.category === c);
            if (!list.length) return null;
            const label = CATEGORY_LABELS[c];
            return (
              <section key={c} className="open-section" aria-labelledby={`lifestyle-${c}`} data-testid={`lifestyle-${c}`}>
                <h2 id={`lifestyle-${c}`} className={`section-title ${styles.sectionTitle}`}>{label.title}</h2>
                <p className={styles.sectionIntro}>{label.intro}</p>
                <ul className={c === "flights" ? styles.grid : styles.shelf}>
                  {list.map((i) => (
                    <li key={i.id} className={styles.item} data-testid="lifestyle-item">
                      {c !== "flights" && (
                        <ItemImage src={coverUrl(i)} title={i.title} author={i.subtitle}
                          kind={c === "books" ? "cover" : "photo"} />
                      )}
                      {i.subtitle && <p className={styles.subtitle}>{i.subtitle}</p>}
                      <h3 className={styles.title}>{i.title}</h3>
                      {i.note && <p className={styles.note}>{i.note}</p>}
                      <a className={styles.button} href={i.href} target="_blank" rel="sponsored noopener">
                        {label.button} on {shopName(i.href)}<span aria-hidden="true"> ↗</span>
                        <span className="visually-hidden"> (opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
