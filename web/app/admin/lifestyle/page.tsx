import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { allItems } from "@/lib/adminLifestyle";
import { affiliateIds } from "@/lib/affiliate";
import { sponsorsSet } from "@/lib/sponsors";
import { CATEGORIES, CATEGORY_LABELS, type Category, type LifestyleItem } from "@/lib/lifestyle";
import { getViewer } from "@/lib/viewer";
import styles from "../admin.module.css";
import { DeleteButton } from "../articles/DeleteButton";
import own from "./lifestyle.module.css";
import { addItem, deleteItem, saveItem } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lifestyle · Admin", robots: { index: false } };

const ERRORS: Record<string, string> = {
  title: "Give the item a title.",
  url: "The link must be a full https:// address, or empty.",
  cover: "The cover must be a full https:// image address, or empty.",
  category: "Unknown category.",
};
const FLASH: Record<string, string> = { added: "Item added.", saved: "Saved.", deleted: "Item deleted." };

type Search = { error?: string; added?: string; saved?: string; deleted?: string };

function Fields({ item, idPrefix, category }: { item?: LifestyleItem; idPrefix: string; category: Category }) {
  const f = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className={own.fields}>
      <div className={styles.field}>
        <label htmlFor={f("title")}>Title</label>
        <input id={f("title")} name="title" className={styles.textInput} defaultValue={item?.title} maxLength={120} required />
      </div>
      <div className={styles.field}>
        <label htmlFor={f("subtitle")}>Subtitle</label>
        <input id={f("subtitle")} name="subtitle" className={styles.textInput} defaultValue={item?.subtitle} maxLength={120} />
        <span className={styles.hint}>Author, brand or country.</span>
      </div>
      <div className={`${styles.field} ${own.wide}`}>
        <label htmlFor={f("note")}>Note</label>
        <input id={f("note")} name="note" className={styles.textInput} defaultValue={item?.note} maxLength={300} />
      </div>
      <div className={`${styles.field} ${own.wide}`}>
        <label htmlFor={f("url")}>Link</label>
        <input id={f("url")} name="url" type="url" className={styles.textInput} defaultValue={item?.url ?? ""} placeholder="https://" />
        <span className={styles.hint}>Paste the plain product or search link. The affiliate ID is added when the page shows it. Without a link the item stays hidden.</span>
      </div>
      {category !== "flights" && (
        <div className={`${styles.field} ${own.wide}`}>
          <label htmlFor={f("cover")}>{category === "books" ? "Cover image" : "Photo"}</label>
          <input id={f("cover")} name="cover" type="url" className={styles.textInput} defaultValue={item?.coverUrl ?? ""} placeholder="https://" />
          <span className={styles.hint}>Leave empty to use the Amazon image of the product in the link. Paste an image address if it is missing or wrong.</span>
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={f("position")}>Order</label>
        <input id={f("position")} name="position" type="number" min={0} max={9999} className={styles.textInput} defaultValue={item?.position ?? 0} />
      </div>
      <label className={own.check}>
        <input type="checkbox" name="visible" defaultChecked={item?.visible ?? true} /> Shown on the page
      </label>
    </div>
  );
}

export default async function LifestyleAdmin({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await getViewer()).admin) notFound();
  const [items, q] = await Promise.all([allItems(), searchParams]);
  const ids = affiliateIds();
  const sponsors = sponsorsSet();
  const flash = Object.keys(FLASH).find((k) => q[k as keyof Search]);
  const byCat = (c: Category) => items.filter((i) => i.category === c);
  return (
    <>
      <SiteHeader />
      <main className="container">
        <p className={styles.crumbs}><Link href="/admin">Admin</Link> / Lifestyle</p>
        <div className={styles.titleRow}>
          <h1 className={styles.heading}>Lifestyle</h1>
          <Link href="/lifestyle" className={styles.button}>View the page</Link>
        </div>
        <p className={`muted ${styles.sub}`}>
          Amazon tag: {ids.amazonTag ? <strong>set</strong> : "not set"} · Booking.com ID: {ids.bookingAid ? <strong>set</strong> : "not set"}.
          {" "}Links work either way; they earn once the IDs are set.
        </p>
        <p className={`muted ${styles.sub}`} data-testid="sponsor-links">
          Sponsored cards: Seeking Alpha {sponsors["seeking-alpha"] ? <strong>set</strong> : "not set"} · Simply
          Wall St {sponsors["simply-wall-st"] ? <strong>set</strong> : "not set"}. A card shows only once its link is set.
        </p>
        {q.error && <p className={styles.flashError} role="alert" data-testid="flash">{ERRORS[q.error] ?? "Something went wrong."}</p>}
        {flash && <p className={styles.flash} role="status" data-testid="flash">{FLASH[flash]}</p>}
        {CATEGORIES.map((c) => (
          <section key={c} className="card section" data-testid={`admin-${c}`}>
            <h2 className={own.catTitle}>{CATEGORY_LABELS[c].title}</h2>
            {byCat(c).length === 0 && <p className="muted">Nothing here yet.</p>}
            <ul className={own.list}>
              {byCat(c).map((i) => (
                <li key={i.id} id={`item-${i.id}`} className={own.item} data-testid="admin-item">
                  <details>
                    <summary className={own.summary}>
                      <strong>{i.title}</strong>
                      {i.subtitle && <span className="muted"> · {i.subtitle}</span>}{" "}
                      {!i.visible ? <span className={styles.badge}>Hidden</span> : !i.url ? <span className={styles.badgeStrong}>No link</span> : null}
                    </summary>
                    <form action={saveItem} className={own.form}>
                      <input type="hidden" name="id" value={i.id} />
                      <Fields item={i} idPrefix={`i${i.id}`} category={c} />
                      <div className={styles.actionsRow}>
                        <button type="submit" className={styles.primary}>Save</button>
                      </div>
                    </form>
                    <form action={deleteItem} className={own.delete}>
                      <input type="hidden" name="id" value={i.id} />
                      <DeleteButton className={styles.button} confirm={`Delete “${i.title}”?`} />
                    </form>
                  </details>
                </li>
              ))}
            </ul>
            <details className={own.add} data-testid="admin-add">
              <summary>Add to {CATEGORY_LABELS[c].title.toLowerCase()}</summary>
              <form action={addItem}>
                <input type="hidden" name="category" value={c} />
                <Fields idPrefix={`new-${c}`} category={c} />
                <button type="submit" className={styles.primary}>Add</button>
              </form>
            </details>
          </section>
        ))}
      </main>
      <SiteFooter />
    </>
  );
}
