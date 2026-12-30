import type { Metadata } from "next";
import { cache } from "react";
import { ResultsReveal } from "@/components/ResultsReveal";
import { JsonLd } from "@/components/JsonLd";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StockView } from "@/components/StockView";
import { VoteBox } from "@/components/VoteBox";
import { formatDate } from "@/lib/format";
import { getPick, todayUtc } from "@/lib/picks";
import { getCloseBefore, getStockById } from "@/lib/stocks";
import { newResults } from "@/lib/reveal";
import { levelChange, tallyXp } from "@/lib/revealRules";
import { emailVerifiedNow, fakeAuth } from "@/lib/session";
import { homeMetadata, siteJsonLd } from "@/lib/seo";
import { sponsorFor } from "@/lib/sponsors";
import { getViewer } from "@/lib/viewer";
import { voteState } from "@/lib/votes";
import { isWatched } from "@/lib/watchlist";
import { WatchButton } from "@/app/watchlist/WatchControls";
import styles from "./home.module.css";

// The pick changes at midnight UTC, so the homepage is rendered per request (it is two small
// queries plus the stock page's own).
export const dynamic = "force-dynamic";

// Read once per request, for the page and what it tells search engines.
const todaysStock = cache(async (date: string) => {
  const pick = await getPick(date);
  return { pick, stock: pick && (await getStockById(pick.stockId)) };
});

export async function generateMetadata(): Promise<Metadata> {
  return homeMetadata((await todaysStock(todayUtc())).stock);
}

export default async function Home() {
  const date = todayUtc();
  const { pick, stock } = await todaysStock(date);
  const { premium, accounts, user, account } = await getViewer();
  // The vote needs accounts (off in the demo) and a pick to vote on (SPEC §5.11). The results are
  // the player's calls scored since the last ones they were shown.
  const canVote = accounts && stock;
  const [votes, reference, results, confirmed] = await Promise.all([
    canVote ? voteState(user?.id ?? null, date) : null,
    canVote ? getCloseBefore(stock.id, date) : null,
    user ? newResults(user.id) : null,
    user ? emailVerifiedNow(user).catch(() => false) : false, // the login service being away never takes the page down
  ]);
  const level = results && levelChange(results.xp, tallyXp(results.calls));
  const watch = premium && user && stock
    ? <WatchButton id={stock.id} watched={await isWatched(user.id, stock.id)} />
    : null;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <JsonLd data={siteJsonLd()} />
        {/* Rendered without results too: once shown, the card keeps them through a refresh. */}
        {user && <ResultsReveal initial={results} premium={premium} />}
        <div
          className={styles.banner}
          data-testid="pick-banner"
          data-pick-method={pick?.method ?? "none"}
          data-pick-stored={String(pick?.stored ?? false)}
          data-ticker={stock?.ticker ?? ""}
        >
          <p className={styles.title}>
            Stock of the day <span aria-hidden="true">—</span>{" "}
            <time dateTime={date}>{formatDate(date)}</time>
          </p>
        </div>
        {stock ? (
          <StockView
            stock={stock}
            premium={premium}
            headerAction={watch}
            sponsor={premium ? null : sponsorFor("stock", stock.ticker)}
            belowHeader={votes && (
              <VoteBox
                key={votes.pickDate} ticker={stock.ticker} initial={votes} signedIn={!!user} confirmed={confirmed}
                verify={user && { email: user.email, fake: fakeAuth(), neon: process.env.NEON_AUTH_BASE_URL ?? null }}
                reference={reference}
                announced={level?.up ? level.after.level : undefined} title={account?.customTitle}
              />
            )}
          />
        ) : (
          <section className="open-section">
            <h1 className="section-title">No stock today</h1>
            <p className="muted" style={{ margin: 0 }}>
              No stock is eligible yet: a stock needs a year of prices first.
              {premium && " Use the search above to open any stock."}
            </p>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
