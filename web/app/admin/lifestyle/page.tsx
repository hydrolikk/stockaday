import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { allCategories, allItems } from "@/lib/adminLifestyle";
import { affiliateIds } from "@/lib/affiliate";
import { sponsorsSet } from "@/lib/sponsors";
import type { LifestyleItem } from "@/lib/lifestyle";
import { type Category, IMAGE_KINDS, type ImageKind, nameInText } from "@/lib/lifestyleRules";
import { getRealViewer } from "@/lib/viewer";
import styles from "../admin.module.css";
import { DeleteButton } from "../articles/DeleteButton";
import own from "./lifestyle.module.css";
import { addCategory, addItem, deleteCategory, deleteItem, saveCategory, saveItem } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lifestyle · Admin", robots: { index: false } };

const ERRORS: Record<string, string> = {
  title: "Give the item a title.",
  url: "The link must be a full https:// address, or empty.",
  cover: "The cover must be a full https:// image address, or empty.",
  category: "Unknown category.",
  name: "Give the category a name with at least one letter or digit.",
  image: "Choose what kind of picture the category shows.",
  exists: "There is already a category at that address. Choose another name.",
  notempty: "Move or delete this category’s items first.",
};
const FLASH: Record<string, string> = { added: "Item added.", saved: "Saved.", deleted: "Item deleted.",
  cadded: "Category added. It shows on the page once it has an item with a link.", csaved: "Category saved.", cdeleted: "Category deleted.",
};
const PICTURES: Record<ImageKind, string> = {
  cover: "Tall covers, for books", photo: "Square photos, for products", none: "No picture, text only",
};

type Search = Partial<Record<"error" | "added" | "saved" | "deleted" | "cadded" | "csaved" | "cdeleted", string>>;

function CategoryFields({ category, idPrefix, position }: { category?: Category; idPrefix: string; position: number }) {
  const f = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className={own.fields}>
      <div className={styles.field}>
        <label htmlFor={f("name")}>Name</label>
        <input id={f("name")} name="name" className={styles.textInput} defaultValue={category?.name} maxLength={40} required />
        <span className={styles.hint}>
          {category ? <>Its page stays at /lifestyle/{category.slug}, whatever the name.</> : <>Its page’s address comes from it: “Desk setup” gives /lifestyle/desk-setup.</>}
        </span>
      </div>
      <div className={styles.field}>
        <label htmlFor={f("button")}>Button</label>
        <input id={f("button")} name="button" className={styles.textInput} defaultValue={category?.button ?? "Shop"} maxLength={24} required />
        <span className={styles.hint}>The words before the shop’s name, as in “Shop on Amazon”.</span>
      </div>
      <div className={`${styles.field} ${own.wide}`}>
        <label htmlFor={f("intro")}>Introduction</label>
        <input id={f("intro")} name="intro" className={styles.textInput} defaultValue={category?.intro} maxLength={160} />
      </div>
      <div className={styles.field}>
        <label htmlFor={f("image")}>Pictures</label>
        <select id={f("image")} name="image" className={styles.textInput} defaultValue={category?.image ?? "photo"}>
          {IMAGE_KINDS.map((k) => <option key={k} value={k}>{PICTURES[k]}</option>)}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={f("position")}>Order</label>
        <input id={f("position")} name="position" type="number" min={0} max={9999} className={styles.textInput} defaultValue={position} />
      </div>
    </div>
  );
}

function Fields({ item, idPrefix, category, categories }: {
  item?: LifestyleItem; idPrefix: string; category: Category; categories: Category[];
}) {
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
      {category.image !== "none" && (
        <div className={`${styles.field} ${own.wide}`}>
          <label htmlFor={f("cover")}>{category.image === "cover" ? "Cover image" : "Photo"}</label>
          <input id={f("cover")} name="cover" type="url" className={styles.textInput} defaultValue={item?.coverUrl ?? ""} placeholder="https://" />
          <span className={styles.hint}>Leave empty to use the Amazon image of the product in the link. Paste an image address if it is missing or wrong.</span>
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={f("position")}>Order</label>
        <input id={f("position")} name="position" type="number" min={0} max={9999} className={styles.textInput} defaultValue={item?.position ?? 0} />
      </div>
      {item && (
        <div className={styles.field}>
          <label htmlFor={f("category")}>Category</label>
          <select id={f("category")} name="category" className={styles.textInput} defaultValue={category.slug}>
            {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </div>
      )}
      <label className={own.check}>
        <input type="checkbox" name="visible" defaultChecked={item?.visible ?? true} /> Shown on the page
      </label>
    </div>
  );
}

export default async function LifestyleAdmin({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await getRealViewer()).admin) notFound();
  const [items, { list: categories, editable }, q] = await Promise.all([allItems(), allCategories(), searchParams]);
  const ids = affiliateIds();
  const sponsors = sponsorsSet();
  const flash = Object.keys(FLASH).find((k) => q[k as keyof Search]);
  const byCat = (c: Category) => items.filter((i) => i.category === c.slug);
  const last = Math.max(0, ...categories.map((c) => c.position));
  return (
    <>
      <SiteHeader />
      <main className="container">
        <p className={styles.crumbs}><Link href="/admin">Admin</Link> / Lifestyle</p>
        <div className={styles.titleRow}>
          <h1 className="page-title">Lifestyle</h1>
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
        {q.error && <p className={styles.flashError} role="alert" data-testid="flash">{Object.hasOwn(ERRORS, q.error) ? ERRORS[q.error] : "Something went wrong."}</p>}
        {flash && <p className={styles.flash} role="status" data-testid="flash">{FLASH[flash]}</p>}
        {categories.map((c) => (
          <section key={c.slug} id={`category-${c.slug}`} className="open-section" data-testid={`admin-${c.slug}`}>
            <h2 className="section-title">{c.name}</h2>
            {editable && (
              <details className={own.category} data-testid="admin-category">
                <summary>Edit this category</summary>
                <form action={saveCategory}>
                  <input type="hidden" name="slug" value={c.slug} />
                  <CategoryFields category={c} idPrefix={`c-${c.slug}`} position={c.position} />
                  <button type="submit" className={styles.primary}>Save category</button>
                </form>
                <form action={deleteCategory} className={own.delete}>
                  <input type="hidden" name="slug" value={c.slug} />
                  <DeleteButton className={styles.button} confirm={`Delete the category “${c.name}”? It must be empty.`} />
                </form>
              </details>
            )}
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
                      <Fields item={i} idPrefix={`i${i.id}`} category={c} categories={categories} />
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
              <summary>Add to {nameInText(c.name)}</summary>
              <form action={addItem}>
                <input type="hidden" name="category" value={c.slug} />
                <Fields idPrefix={`new-${c.slug}`} category={c} categories={categories} />
                <button type="submit" className={styles.primary}>Add</button>
              </form>
            </details>
          </section>
        ))}
        <section className="open-section" data-testid="admin-new-category">
          <h2 className="section-title">New category</h2>
          {editable ? (
            <form action={addCategory}>
              <CategoryFields idPrefix="new-category" position={last + 1} />
              <button type="submit" className={styles.primary}>Add category</button>
            </form>
          ) : (
            <p className="muted">Categories can be added and changed here after tonight&rsquo;s update of the database.</p>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
