import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isDemo } from "@/lib/demo";
import { shelves } from "@/lib/lifestyle";
import { nameInText } from "@/lib/lifestyleRules";
import { CategoryMenu } from "../CategoryMenu";
import { ShelfList } from "../ShelfList";
import { Top } from "../Top";
import styles from "../lifestyle.module.css";

// One category of the Lifestyle page, whole (SPEC §5.10). Open without the password too.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ category: string }> };

const find = async (params: Props["params"]) => {
  const { category } = await params;
  return isDemo() ? undefined : (await shelves()).find((c) => c.slug === category);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shelf = await find(params);
  if (!shelf) return { title: "Page not found" };
  return {
    title: `${shelf.name} · Lifestyle`,
    description: shelf.intro || undefined,
    alternates: { canonical: `/lifestyle/${shelf.slug}` },
  };
}

export default async function CategoryPage({ params }: Props) {
  const shelf = await find(params);
  if (!shelf) notFound();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <Top title={shelf.name} intro={shelf.intro} />
        <CategoryMenu categories={(await shelves()).map(({ slug, name }) => ({ slug, name }))} current={shelf.slug} />
        <section className={styles.all} aria-labelledby="all" data-testid={`lifestyle-${shelf.slug}`}>
          <h2 id="all" className="visually-hidden">All {nameInText(shelf.name)}</h2>
          <ShelfList shelf={shelf} />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
