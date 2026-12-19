import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { formatDate } from "@/lib/format";
import { HORIZONS, HORIZON_ADJECTIVE, HORIZON_LABEL, type Horizon } from "@/lib/voteDates";
import { getViewer } from "@/lib/viewer";
import { BOARD_SIZE, type MyVote, type Player, leaderboard, minAccuracyVotes, myVotes, playerName } from "@/lib/votes";
import styles from "./leaderboard.module.css";

// The leaderboard (SPEC §5.11): open to everyone, read at request time. One board per vote
// horizon (?h=7, the default, or ?h=90). Players are ranked by right guesses and, once they have
// enough scored votes (LEADERBOARD_MIN_VOTES), by accuracy.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Leaderboard",
  description: "Who calls the stock of the day best: the most right guesses and the best accuracy.",
  alternates: { canonical: "/leaderboard" },
};

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function Board({ title, note, rows, rank, me, testId }: {
  title: string; note: string; rows: Player[]; rank: (p: Player) => number; me: string | null; testId: string;
}) {
  return (
    <section className={`card ${styles.board}`} data-testid={testId}>
      <h2 className="section-title">{title}</h2>
      <p className={styles.note}>{note}</p>
      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Nobody yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Right</th><th scope="col">Accuracy</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.userId} className={p.userId === me ? styles.mine : undefined} data-me={p.userId === me || undefined}>
                <td className={styles.rank}>{rank(p)}</td>
                <td className={styles.player}>{p.name}</td>
                <td>{p.right}<span className={styles.of}>/{p.right + p.wrong}</span></td>
                <td>{pct(p.accuracy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function VoteRow({ v, premium }: { v: MyVote; premium: boolean }) {
  const result = v.outcome === null ? `Scored after ${formatDate(v.scoredAfter)}`
    : v.outcome === "flat" ? "Flat: not counted"
      : v.outcome === "void" ? "No prices: not counted"
        : v.outcome === v.direction ? "Right" : "Wrong";
  const tone = v.outcome === null || v.outcome === "flat" || v.outcome === "void" ? styles.pending
    : v.outcome === v.direction ? styles.right : styles.wrong;
  return (
    <tr>
      <td>{formatDate(v.pickDate)}</td>
      <td>{v.ticker && (premium ? <Link href={`/stock/${encodeURIComponent(v.ticker)}`}>{v.ticker}</Link> : v.ticker)}</td>
      <td className={styles.nowrap}>{HORIZON_LABEL[v.horizon]}</td>
      <td className={styles.nowrap}>{v.direction === "up" ? "▲ Up" : "▼ Down"}</td>
      <td className={tone}>{result}</td>
    </tr>
  );
}

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ h?: string }> }) {
  const v = await getViewer();
  if (!v.accounts) notFound();
  const horizon: Horizon = (await searchParams).h === "90" ? 90 : 7;
  const me = v.user?.id ?? null;
  const [board, mine, name] = await Promise.all([
    leaderboard(me, horizon), me ? myVotes(me) : Promise.resolve([]),
    me ? playerName(me) : Promise.resolve(null),
  ]);
  const pending = mine.filter((x) => x.outcome === null && x.horizon === horizon).length;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.wrap}>
          <h1 className={styles.heading}>Leaderboard</h1>
          <p className={styles.intro}>
            Every day, registered users call the <Link href="/">stock of the day</Link>: will it close
            higher or lower a week later, and 90 days later? A call compares the close before the pick
            day with the last close a week or 90 days after it. A flat result counts for nobody. Each
            horizon has its own board. Just for fun: not investment advice.
          </p>
          <nav className={styles.tabs} aria-label="Vote horizon" data-testid="horizon-tabs">
            {HORIZONS.map((h) => (
              <Link
                key={h} href={h === 7 ? "/leaderboard" : `/leaderboard?h=${h}`}
                aria-current={h === horizon ? "page" : undefined}
                className={h === horizon ? styles.tabOn : styles.tab}
              >
                {HORIZON_LABEL[h]}
              </Link>
            ))}
          </nav>

          {v.user && name ? (
            <section className={`card ${styles.me}`} data-testid="my-record">
              <div>
                <p className={styles.meName}>{name.name}</p>
                <p className={styles.small} style={{ margin: "0 0 4px" }}>{HORIZON_ADJECTIVE[horizon]} votes</p>
                <Link href="/account#leaderboard-name" className={styles.small}>
                  {name.nickname ? "Change your leaderboard name" : "Pick a leaderboard name"}
                </Link>
              </div>
              <dl className={styles.stats}>
                <div><dt>Right</dt><dd>{board.me?.right ?? 0}</dd></div>
                <div><dt>Wrong</dt><dd>{board.me?.wrong ?? 0}</dd></div>
                <div><dt>Accuracy</dt><dd>{board.me ? pct(board.me.accuracy) : "—"}</dd></div>
                <div><dt>Waiting</dt><dd>{pending}</dd></div>
                <div><dt>Rank</dt><dd>{board.me ? `#${board.me.rightRank}` : "—"}</dd></div>
              </dl>
            </section>
          ) : (
            <section className={`card ${styles.me}`} data-testid="join">
              <p style={{ margin: 0 }}>Register to vote on each day&rsquo;s stock and join the leaderboard.</p>
              <div className={styles.cta}>
                <Link href="/auth/sign-up?next=/" className={styles.primary}>Register</Link>
                <Link href="/auth/sign-in?next=/leaderboard" className={styles.secondary}>Log in</Link>
              </div>
            </section>
          )}

          {board.players === 0 && (
            <p className="muted" data-testid="empty">No votes have been scored yet: the first scores come a week after the first votes.</p>
          )}
          <div className={styles.boards}>
            <Board
              title="Most right guesses" testId="board-right" me={me} rows={board.byRight} rank={(p) => p.rightRank}
              note={`Top ${BOARD_SIZE}. Ties go to the better accuracy.`}
            />
            <Board
              title="Best accuracy" testId="board-accuracy" me={me} rows={board.byAccuracy} rank={(p) => p.accuracyRank!}
              note={`Players with at least ${minAccuracyVotes()} scored votes. Ties go to more right guesses.`}
            />
          </div>

          {mine.length > 0 && (
            <section className={`card ${styles.board}`} data-testid="my-votes">
              <h2 className="section-title">Your recent votes</h2>
              <table className={styles.table}>
                <thead><tr><th scope="col">Day</th><th scope="col">Stock</th><th scope="col">Horizon</th><th scope="col">Vote</th><th scope="col">Result</th></tr></thead>
                <tbody>{mine.map((x) => <VoteRow key={`${x.pickDate}-${x.horizon}`} v={x} premium={v.premium} />)}</tbody>
              </table>
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
