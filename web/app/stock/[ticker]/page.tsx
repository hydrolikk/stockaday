import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Paywall } from "@/components/Paywall";
import { StockView } from "@/components/StockView";
import { canViewStock } from "@/lib/access";
import { companyName } from "@/lib/names";
import { getPick, todayUtc } from "@/lib/picks";
import { findStock } from "@/lib/stocks";
import { sponsorFor } from "@/lib/sponsors";
import { getViewer } from "@/lib/viewer";
import { isWatched } from "@/lib/watchlist";
import { WatchButton } from "@/app/watchlist/WatchControls";
import { canonical, membersOnly } from "@/lib/seo";

// Rendered per request: who may see the page depends on the visitor (SPEC §5.6).
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await findStock((await params).ticker);
  if (found.kind !== "found") return { title: "Stock not found" };
  return {
    title: `${companyName(found.stock.securityName)} (${found.stock.ticker})`,
    alternates: canonical(`/stock/${encodeURIComponent(found.stock.ticker)}`),
    ...membersOnly(),
  };
}

export default async function StockPage({ params }: Props) {
  const raw = (await params).ticker;
  const found = await findStock(raw);
  if (found.kind === "missing") notFound();
  if (found.kind === "redirect") redirect(`/stock/${encodeURIComponent(found.ticker)}`);
  const { stock } = found;
  if (decodeURIComponent(raw) !== stock.ticker) redirect(`/stock/${encodeURIComponent(stock.ticker)}`);

  const viewer = await getViewer();
  const pick = viewer.premium ? null : await getPick(todayUtc());
  const allowed = canViewStock(viewer.premium, stock.id, pick?.stockId ?? null);
  // Members get the watchlist button (SPEC §5.12).
  const watch = viewer.premium && viewer.user
    ? <WatchButton id={stock.id} watched={await isWatched(viewer.user.id, stock.id)} />
    : null;

  return (
    <>
      <SiteHeader />
      <main className="container">
        {allowed ? <StockView
          stock={stock} premium={viewer.premium} headerAction={watch}
          sponsor={viewer.premium ? null : sponsorFor("stock", stock.ticker)}
        /> : (
          <Paywall viewer={viewer} title={`${companyName(stock.securityName)} (${stock.ticker})`}>
            <p className="muted" style={{ margin: 0 }}>This stock page is for members.</p>
          </Paywall>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
