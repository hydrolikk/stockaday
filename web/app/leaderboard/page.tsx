import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LevelBadge, LevelCard, TierList, XpRules } from "@/components/Level";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { formatDate } from "@/lib/format";
import { todayUtc } from "@/lib/picks";
import { HORIZONS, HORIZON_ADJECTIVE, HORIZON_LABEL, type Horizon } from "@/lib/voteDates";
import { getViewer } from "@/lib/viewer";
import {
  BOARD_SIZE, type MyVote, type Player, type XpPlayer, leaderboard, minAccuracyVotes, myVotes, playerName,
  playerStreaks, playerXp, xpBoard,
} from "@/lib/votes";
import { LIFETIME, type Season, daysLeft, parseSeason, seasonOf, seasonsUpTo } from "@/lib/seasons";
import { formatXp } from "@/lib/xp";
import { type BoardSummary, viewerBoards } from "@/lib/privateBoards";
import { Picker } from "./Picker";
import styles from "./leaderboard.module.css";

// The leaderboard (SPEC §5.11): open to everyone, read at request time. One board per vote
// horizon (?h=7, the default, or ?h=90). Players are ranked by right guesses and, once they have
// enough scored votes (LEADERBOARD_MIN_VOTES), by accuracy. ?h=xp ranks them by XP and shows the
// levels and how XP is earned. Every name carries its level and title. Each tab is cut by season
// (?s=2027-q1, a calendar quarter; the current one by default) or lifetime (?s=all). A member of
// private leaderboards can show just one of them (?b=<id>); anyone else gets a 404 for it.
export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ b?: string }> }): Promise<Metadata> {
  const { b } = await searchParams;
  return {
    title: "Leaderboard",
    description: "Who calls the stock of the day best: the most right guesses and the best accuracy.",
    alternates: { canonical: "/leaderboard" },
    ...(b ? { robots: { index: false, follow: false } } : {}),
  };
}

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
                <td className={styles.player}><span data-testid="player-name">{p.name}</span><LevelBadge xp={p.xp} /></td>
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

function XpBoardCard({ rows, me, season }: { rows: XpPlayer[]; me: string | null; season: Season | null }) {
  return (
    <section className={`card ${styles.board}`} data-testid="board-xp">
      <h2 className="section-title">Most XP</h2>
      <p className={styles.note}>
        Top {BOARD_SIZE}. {season ? `XP earned in ${season.label}` : "All XP so far"}, from voting, right calls and streaks.
      </p>
      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Nobody yet.</p>
      ) : (
        <table className={styles.table}>
          <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" className={styles.num}>XP</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.userId} className={p.userId === me ? styles.mine : undefined} data-me={p.userId === me || undefined}>
                <td className={styles.rank}>{p.rank}</td>
                <td className={styles.player}><span data-testid="player-name">{p.name}</span><LevelBadge xp={p.totalXp} /></td>
                <td className={`${styles.num} ${styles.nowrap}`}>{formatXp(p.xp)}</td>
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

type Tab = Horizon | "xp";
const TABS: { tab: Tab; label: string }[] = [
  ...HORIZONS.map((h) => ({ tab: h, label: HORIZON_LABEL[h] })),
  { tab: "xp", label: "XP" },
];

/** The URL of a tab, season and board; the defaults (1 week, the current season, everyone) are left out. */
function boardHref(tab: Tab, seasonKey: string, current: string, board: number | null): string {
  const q = new URLSearchParams();
  if (tab !== 7) q.set("h", String(tab));
  if (seasonKey !== current) q.set("s", seasonKey);
  if (board) q.set("b", String(board));
  const qs = q.toString();
  return qs ? `/leaderboard?${qs}` : "/leaderboard";
}

function seasonNote(season: Season | null, today: string, first: Season): string {
  if (!season) return `All seasons since ${first.label}.`;
  const dates = `${formatDate(season.start)} to ${formatDate(season.end)}`;
  if (season.end < today) return `${dates}. Final.`;
  const left = daysLeft(season, today);
  return `${dates}. ${left} ${left === 1 ? "day" : "days"} left.`;
}

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ h?: string; s?: string; b?: string }> }) {
  const v = await getViewer();
  if (!v.accounts) notFound();
  const { h, s, b } = await searchParams;
  const tab: Tab = h === "xp" ? "xp" : h === "90" ? 90 : 7;
  const horizon: Horizon = tab === "xp" ? 7 : tab;
  const today = todayUtc();
  const current = seasonOf(today);
  const seasons = seasonsUpTo(today);
  const season: Season | null = s === LIFETIME ? null : parseSeason(s, today) ?? current;
  const seasonKey = season?.key ?? LIFETIME;
  const me = v.user?.id ?? null;
  const myBoards: BoardSummary[] = me ? await viewerBoards(me) : [];
  const priv = b === undefined ? null : myBoards.find((x) => String(x.id) === b) ?? null;
  if (b !== undefined && !priv) notFound(); // not a member, or no such board: it stays private
  const boardId = priv?.id ?? null;
  const href = (t: Tab, sk: string, bid: number | null = boardId) => boardHref(t, sk, current.key, bid);
  const [board, xps, mine, name, myXp, streaks] = await Promise.all([
    tab === "xp" ? null : leaderboard(me, horizon, season, boardId), tab === "xp" ? xpBoard(me, season, boardId) : null,
    me ? myVotes(me) : Promise.resolve([]), me ? playerName(me) : Promise.resolve(null),
    me ? playerXp(me) : Promise.resolve(0), me && tab === "xp" ? playerStreaks(me, today) : null,
  ]);
  const where = season ? `in ${season.label}` : "lifetime";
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
            horizon has its own board, by season (a calendar quarter) or lifetime. Votes, right calls and
            streaks also earn XP and levels. Just for fun: not investment advice.
          </p>
          {priv && (
            <div className={styles.privateHead} data-testid="private-head">
              <p className={styles.eyebrow}>Private leaderboard</p>
              <h2 className={styles.privateName}>{priv.name}</h2>
              <span className={styles.small}>by {priv.owner} · {priv.members} {priv.members === 1 ? "member" : "members"} ·{" "}
                <Link href="/account#private-leaderboards">Manage</Link></span>
            </div>
          )}
          <nav className={styles.tabs} aria-label="Board" data-testid="horizon-tabs">
            {TABS.map((t) => (
              <Link
                key={t.tab} href={href(t.tab, seasonKey)} aria-current={t.tab === tab ? "page" : undefined}
                className={t.tab === tab ? styles.tabOn : styles.tab}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          <div className={styles.season} data-testid="season">
            {myBoards.length > 0 && (
              <Picker
                label="Board" testId="board-picker" value={boardId ? String(boardId) : "everyone"}
                options={[
                  { value: "everyone", label: "Everyone", href: href(tab, seasonKey, null) },
                  ...myBoards.map((x) => ({ value: String(x.id), label: x.name, href: href(tab, seasonKey, x.id) })),
                ]}
              />
            )}
            <Picker
              label="Season" testId="season-picker" value={seasonKey}
              options={[
                ...seasons.map((x) => ({
                  value: x.key, href: href(tab, x.key),
                  label: x.key === current.key ? `${x.label} (now)` : x.label,
                })),
                { value: LIFETIME, href: href(tab, LIFETIME), label: "Lifetime" },
              ]}
            />
            <p className={styles.seasonNote} data-testid="season-note">{seasonNote(season, today, seasons[seasons.length - 1])}</p>
          </div>

          {v.user && name && tab === "xp" && streaks ? (
            <section className={`card ${styles.me} ${styles.meXp}`} data-testid="my-record">
              <div className={styles.meXpName}>
                <p className={styles.meName}>{name.name}</p>
                <p className={styles.small} style={{ margin: 0 }} data-testid="season-rank">
                  {xps?.me ? `${formatXp(xps.me.xp)} ${where} · #${xps.me.rank} of ${xps.players}` : `No XP ${where} yet`}
                </p>
                <Link href="/account#leaderboard-name" className={styles.small}>
                  {name.nickname ? "Change your leaderboard name" : "Pick a leaderboard name"}
                </Link>
              </div>
              <LevelCard xp={myXp} streaks={streaks} />
            </section>
          ) : v.user && name && board ? (
            <section className={`card ${styles.me}`} data-testid="my-record">
              <div>
                <p className={styles.meName}>{name.name}</p>
                <LevelBadge xp={myXp} />
                <p className={styles.small} style={{ margin: "0 0 4px" }}>{HORIZON_ADJECTIVE[horizon]} votes, {where}</p>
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

          {board?.players === 0 && (
            <p className="muted" data-testid="empty">
              {season ? `No votes scored in ${season.label} yet.` : "No votes have been scored yet: the first scores come a week after the first votes."}
            </p>
          )}
          {xps && (
            <>
              <XpBoardCard rows={xps.rows} me={me} season={season} />
              <section className={`card ${styles.board}`} id="levels" data-testid="levels">
                <h2 className="section-title">Levels</h2>
                <p className={styles.note}>Nine titles of five levels each. XP never goes down.</p>
                <TierList xp={me ? myXp : null} />
              </section>
              <section className={`card ${styles.board}`} data-testid="earn-xp">
                <h2 className="section-title">How to earn XP</h2>
                <XpRules />
              </section>
            </>
          )}
          {board && (
          <div className={styles.boards}>
            <Board
              title="Most right guesses" testId="board-right" me={me} rows={board.byRight} rank={(p) => p.rightRank}
              note={`Top ${BOARD_SIZE}${season ? `, votes scored in ${season.label}` : ""}. Ties go to the better accuracy.`}
            />
            <Board
              title="Best accuracy" testId="board-accuracy" me={me} rows={board.byAccuracy} rank={(p) => p.accuracyRank!}
              note={`Players with at least ${minAccuracyVotes()} scored votes${season ? ` in ${season.label}` : ""}. Ties go to more right guesses.`}
            />
          </div>
          )}

          {mine.length > 0 && tab !== "xp" && (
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
