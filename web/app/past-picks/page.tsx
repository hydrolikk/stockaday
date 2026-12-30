import type { Metadata } from "next";
import { PageLink } from "@/components/PageLink";
import { SiteFooter } from "@/components/SiteFooter";
import { Paywall } from "@/components/Paywall";
import { SiteHeader } from "@/components/SiteHeader";
import { getViewer } from "@/lib/viewer";
import { formatDate, formatPercent } from "@/lib/format";
import { companyName } from "@/lib/names";
import { returnSincePick } from "@/lib/pastPick";
import { getPastPicks, todayUtc } from "@/lib/picks";
import styles from "./past-picks.module.css";
import { membersOnly } from "@/lib/seo";

export const dynamic = "force-dynamic"; // today's pick changes at midnight UTC

export const metadata: Metadata = { title: "Past picks", ...membersOnly() };

export default async function PastPicks() {
  const viewer = await getViewer();
  if (!viewer.premium) {
    return (
      <>
        <SiteHeader />
        <main className="container"><Paywall viewer={viewer} title="Past picks" /></main>
        <SiteFooter />
      </>
    );
  }
  const today = todayUtc();
  const picks = await getPastPicks(today);
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Past picks</h1>
        <p className="page-intro">
          Every stock of the day, newest first. The return runs from the close before the pick
          date to the latest close, adjusted for splits but not dividends.
        </p>
        <section className="open-section">
          {picks.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No picks yet.</p>
          ) : (
            <table className={styles.table} data-testid="past-picks">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Stock</th>
                  <th scope="col" className={styles.right}>Return since pick</th>
                </tr>
              </thead>
              <tbody>
                {picks.map((p) => {
                  const r = returnSincePick(p);
                  return (
                    <tr key={p.date} data-testid="past-pick" data-date={p.date}>
                      <td className={`num ${styles.date}`}>
                        {formatDate(p.date)}
                        {p.date === today && <span className={styles.today}>Today</span>}
                      </td>
                      <td>
                        <PageLink href={`/stock/${encodeURIComponent(p.ticker)}`} className={styles.ticker}>
                          {p.ticker}
                        </PageLink>
                        <span className={styles.name}>{companyName(p.securityName)}</span>
                        {!p.active && (
                          <span className={styles.badge} title={p.delistedOn ? `Delisted on ${formatDate(p.delistedOn)}` : "Delisted"}>
                            Delisted
                          </span>
                        )}
                      </td>
                      <td className={`num ${styles.right}`} data-testid="pick-return">
                        {r == null ? (
                          <span className="muted" title="No session has closed since the pick">—</span>
                        ) : (
                          <>
                            {formatPercent(r)}
                            <span className={styles.since}>to {formatDate(p.lastDate!)}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
