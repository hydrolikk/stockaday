import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StockView } from "@/components/StockView";
import { companyName } from "@/lib/names";
import { findStock } from "@/lib/stocks";

// Data changes once a night: each page is cached on its first visit and refreshed hourly, and
// the nightly job rebuilds them all through /api/revalidate (SPEC §5).
export const revalidate = 3600;

// No page is built in advance (the build never needs the database), but declaring the params
// is what lets Next.js cache this dynamic route at all; without it every visit renders anew.
export async function generateStaticParams(): Promise<{ ticker: string }[]> {
  return [];
}

type Props = { params: Promise<{ ticker: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await findStock((await params).ticker);
  if (found.kind !== "found") return { title: "Stock not found" };
  return { title: `${companyName(found.stock.securityName)} (${found.stock.ticker})` };
}

export default async function StockPage({ params }: Props) {
  const raw = (await params).ticker;
  const found = await findStock(raw);
  if (found.kind === "missing") notFound();
  if (found.kind === "redirect") redirect(`/stock/${encodeURIComponent(found.ticker)}`);
  const { stock } = found;
  if (decodeURIComponent(raw) !== stock.ticker) redirect(`/stock/${encodeURIComponent(stock.ticker)}`);

  return (
    <>
      <SiteHeader />
      <main className="container">
        <StockView stock={stock} />
      </main>
      <SiteFooter />
    </>
  );
}
