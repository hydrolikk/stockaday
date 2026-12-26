import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import lb from "@/app/leaderboard/leaderboard.module.css";
import { AchievementGrid } from "@/components/Achievements";
import { Avatar, LevelCard } from "@/components/Level";
import { achievementsFor } from "@/lib/achievementStats";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { BotIcon } from "@/components/PlayerLink";
import { StreamIcons } from "@/components/StreamIcons";
import { VoteTable } from "@/components/VoteRow";
import { todayUtc } from "@/lib/picks";
import { headToHead, profileByNumber, sectorMin, type Tally } from "@/lib/profile";
import { type Season, seasonOf } from "@/lib/seasons";
import { HORIZONS, HORIZON_LABEL } from "@/lib/voteDates";
import { getViewer } from "@/lib/viewer";
import { leaderboard, playerStreaks, playerXp, xpBoard } from "@/lib/votes";
import { streamsOf } from "@/lib/streams";
import { levelFor } from "@/lib/xp";
import { blockedBy } from "@/lib/blocks";
import { hasReported } from "@/lib/nameReports";
import { unblockPlayerAction } from "./actions";
import { BlockPlayer } from "./BlockPlayer";
import { ReportName } from "./ReportName";
import styles from "./player.module.css";

// A player's public profile (SPEC §5.11), reached from their name on a board. Read at request
// time; kept out of search engines. 404 for a player with no vote on a finished pick day.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Player", robots: { index: false, follow: false } };

const pct = (t: Tally) => (t.right + t.wrong ? `${Math.round((t.right / (t.right + t.wrong)) * 100)}%` : "—");
const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** A 0–100% bar with a mark at 50%, and the count behind it. */
function Meter({ label, right, scored, testId }: { label: string; right: number; scored: number; testId?: string }) {
  const share = scored ? right / scored : 0;
  return (
    <div className={styles.meter} data-testid={testId}>
      <div className={styles.meterHead}>
        <span>{label}</span>
        <span className={styles.meterValue}>
          {scored ? `${Math.round(share * 100)}%` : "—"} <span className={lb.of}>· {right} of {scored}</span>
        </span>
      </div>
      <div className={styles.track} role="img" aria-label={`${label}: ${right} right of ${scored}`}>
        <span className={styles.fill} style={{ width: `${share * 100}%` }} />
        <span className={styles.half} />
      </div>
    </div>
  );
}

function rankText(r: { rank: number; of: number } | null) {
  return r ? <>#{r.rank} <span className={lb.of}>of {r.of}</span></> : <span className={lb.of}>Not ranked</span>;
}

/** The page of a player the visitor blocked: who it is, and the way back. */
function BlockedPage({ playerNo, name }: { playerNo: number; name: string }) {
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={lb.wrap}>
          <p className={styles.back}><Link href="/leaderboard">← Leaderboard</Link></p>
          <section data-testid="blocked-player">
            <h1 className={`page-title ${styles.name}`}>{name}</h1>
            <p className={styles.blocked}>
              You blocked this player. You no longer see them on the leaderboards, and their
              invitations do not reach you. They are not told.
            </p>
            <form action={unblockPlayerAction}>
              <input type="hidden" name="player" value={playerNo} />
              <button type="submit" className={styles.reason}>Unblock</button>
            </form>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

export default async function PlayerPage({ params }: { params: Promise<{ no: string }> }) {
  const v = await getViewer();
  if (!v.accounts) notFound();
  const { no } = await params;
  if (!/^[1-9]\d{0,17}$/.test(no)) notFound();
  const today = todayUtc();
  const p = await profileByNumber(Number(no), today);
  if (!p) notFound();
  const me = v.user?.id ?? null;
  const own = me === p.userId;
  const blocks = own || p.bot ? null : await blockedBy(me); // null: cannot be blocked
  if (blocks?.has(p.userId)) return <BlockedPage playerNo={p.playerNo} name={p.name} />;
  const current: Season = seasonOf(today);

  const achievements = await achievementsFor(p.userId, today); // first: it may award XP
  const [xp, streaks, streams, h2h, reported, ...boards] = await Promise.all([
    playerXp(p.userId), playerStreaks(p.userId, today), streamsOf([p.userId]),
    me && !own ? headToHead(me, p.userId, today) : null,
    p.nickname && !own && !p.bot ? hasReported(me, p.userId, p.nickname) : null, // null: no name to report
    xpBoard(p.userId, current), xpBoard(p.userId, null),
    ...HORIZONS.flatMap((h) => [leaderboard(p.userId, h, current), leaderboard(p.userId, h, null)]),
  ]);
  const [xpSeason, xpLife, ...horizonBoards] = boards as [
    Awaited<ReturnType<typeof xpBoard>>, Awaited<ReturnType<typeof xpBoard>>, ...Awaited<ReturnType<typeof leaderboard>>[]
  ];
  const ranks: { label: string; tab: string; season: { rank: number; of: number } | null; life: { rank: number; of: number } | null }[] = [
    {
      label: "XP", tab: "xp",
      season: xpSeason.me ? { rank: xpSeason.me.rank, of: xpSeason.players } : null,
      life: xpLife.me ? { rank: xpLife.me.rank, of: xpLife.players } : null,
    },
    ...HORIZONS.map((h, i) => {
      const [s, l] = [horizonBoards[i * 2], horizonBoards[i * 2 + 1]];
      return {
        label: `${HORIZON_LABEL[h]}: right guesses`, tab: String(h),
        season: s.me ? { rank: s.me.rightRank, of: s.players } : null,
        life: l.me ? { rank: l.me.rightRank, of: l.players } : null,
      };
    }),
  ];
  const level = levelFor(xp);
  const totalCalls = p.calls.up + p.calls.down;
  const boardLink = (tab: string, life: boolean) => {
    const q = new URLSearchParams();
    if (tab !== "7") q.set("h", tab);
    if (life) q.set("s", "all");
    const qs = q.toString();
    return qs ? `/leaderboard?${qs}` : "/leaderboard";
  };

  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={lb.wrap}>
          <p className={styles.back}><Link href="/leaderboard">← Leaderboard</Link></p>

          <section className={styles.head} data-testid="profile-head">
            <Avatar name={p.name} xp={xp} />
            <div className={styles.headText}>
              <h1 className={`page-title ${styles.name}`}><span data-testid="profile-name">{p.name}</span>{p.bot && <BotIcon />}<StreamIcons links={streams.get(p.userId)} name={p.name} /></h1>
              <p className={styles.sub}>Level {level.level} · {p.title || level.name}</p>
              {p.bot && <p className={styles.sub} data-testid="bot-label">Robot player: an automated account.</p>}
              <p className={styles.sub}>Player since {MONTH.format(new Date(`${p.memberSince}T00:00:00Z`))}</p>
            </div>
            {(reported !== null || blocks) && (
              <div className={styles.playerActions}>
                {me === null ? (
                  <p className={styles.reported} data-testid="report-name">
                    <Link href={`/auth/sign-in?next=${encodeURIComponent(`/player/${p.playerNo}`)}`} className={styles.report}>
                      Log in to {!blocks ? "report this name" : reported === null ? "block this player" : "report or block this player"}
                    </Link>
                  </p>
                ) : (
                  <>
                    {reported !== null && <ReportName playerNo={p.playerNo} name={p.name} reported={reported} />}
                    {blocks && <BlockPlayer playerNo={p.playerNo} name={p.name} />}
                  </>
                )}
              </div>
            )}
            {own && (
              <p className={styles.ownNote} data-testid="own-note">
                This is how other players see you. <Link href="/account">Your account</Link>
              </p>
            )}
          </section>

          <div className="open-grid">
            <section className="open-section" data-testid="profile-record">
              <h2 className="section-title">Record</h2>
              <p className={lb.note}>Lifetime. Flat and void results count for nobody.</p>
              <table className={lb.table}>
                <thead>
                  <tr><th scope="col">Horizon</th><th scope="col">Right</th><th scope="col">Accuracy</th><th scope="col">Waiting</th></tr>
                </thead>
                <tbody>
                  {HORIZONS.map((h) => {
                    const t = p.byHorizon[h];
                    return (
                      <tr key={h}>
                        <th scope="row" className={lb.nowrap}>{HORIZON_LABEL[h]}</th>
                        <td>{t.right}<span className={lb.of}>/{t.right + t.wrong}</span></td>
                        <td>{pct(t)}</td>
                        <td>{t.waiting}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            <section className="open-section" data-testid="profile-ranks">
              <h2 className="section-title">Rankings</h2>
              <p className={lb.note}>On the public boards. Right guesses rank by count, ties to the better accuracy.</p>
              <table className={lb.table}>
                <thead>
                  <tr><th scope="col">Board</th><th scope="col">{current.label}</th><th scope="col">Lifetime</th></tr>
                </thead>
                <tbody>
                  {ranks.map((r) => (
                    <tr key={r.tab}>
                      <th scope="row">{r.label}</th>
                      <td className={lb.nowrap}><Link className="player-link" href={boardLink(r.tab, false)}>{rankText(r.season)}</Link></td>
                      <td className={lb.nowrap}><Link className="player-link" href={boardLink(r.tab, true)}>{rankText(r.life)}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          <section className="open-section" data-testid="profile-level">
            <LevelCard xp={xp} streaks={streaks} rulesHref="/leaderboard?h=xp#levels" title={p.title} />
          </section>

          <section className="open-section" data-testid="profile-achievements">
            <h2 className="section-title">Achievements</h2>
            <p className={lb.note} data-testid="achievement-count">
              {achievements.filter((x) => x.earned).length} of {achievements.length} earned.
            </p>
            {achievements.some((x) => x.earned) ? (
              <AchievementGrid states={achievements} onlyEarned />
            ) : (
              <p className="muted" style={{ margin: 0 }}>None yet.</p>
            )}
          </section>

          {h2h && (
            <section className="open-section" data-testid="head-to-head">
              <h2 className="section-title">You and {p.name}</h2>
              {h2h.together === 0 ? (
                <p className="muted" style={{ margin: 0 }}>You have not voted on the same picks yet.</p>
              ) : (
                <dl className={lb.stats}>
                  <div><dt>Same picks</dt><dd>{h2h.together}</dd></div>
                  <div><dt>You agreed</dt><dd>{Math.round((h2h.agreed / h2h.together) * 100)}%</dd></div>
                  <div><dt>You were right</dt><dd>{h2h.youRight}<span className={lb.of}>/{h2h.scored}</span></dd></div>
                  <div><dt>{p.name} was right</dt><dd>{h2h.themRight}<span className={lb.of}>/{h2h.scored}</span></dd></div>
                </dl>
              )}
            </section>
          )}

          <div className="open-grid">
            <section className="open-section" data-testid="profile-seasons">
              <h2 className="section-title">Accuracy by season</h2>
              <p className={lb.note}>A call counts in the quarter of the close that decides it. The mark is 50%.</p>
              {p.seasons.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No call scored yet.</p>
              ) : p.seasons.map((s) => (
                <div key={s.key} className={styles.group}>
                  <h3 className={styles.groupTitle}>{s.label}</h3>
                  {HORIZONS.map((h) => {
                    const t = s.byHorizon[h];
                    return t.right + t.wrong > 0 && (
                      <Meter key={h} label={HORIZON_LABEL[h]} right={t.right} scored={t.right + t.wrong} testId={`season-${s.key}-${h}`} />
                    );
                  })}
                </div>
              ))}
            </section>

            <section className="open-section" data-testid="profile-style">
              <h2 className="section-title">Calls</h2>
              <p className={lb.note}>Both horizons, lifetime.</p>
              <dl className={lb.stats}>
                <div><dt>Up calls</dt><dd data-testid="up-share">{totalCalls ? Math.round((p.calls.up / totalCalls) * 100) : 0}%</dd></div>
                <div><dt>Down calls</dt><dd>{totalCalls ? Math.round((p.calls.down / totalCalls) * 100) : 0}%</dd></div>
                <div><dt>Right against the crowd</dt><dd data-testid="contrarian">{p.contrarian}</dd></div>
              </dl>
              <div className={styles.meters}>
                <Meter label="When calling up" right={p.calls.upTally.right} scored={p.calls.upTally.right + p.calls.upTally.wrong} />
                <Meter label="When calling down" right={p.calls.downTally.right} scored={p.calls.downTally.right + p.calls.downTally.wrong} />
              </div>

              <h3 className={styles.groupTitle} style={{ marginTop: 16 }}>By sector</h3>
              {p.sectors.length === 0 ? (
                <p className="muted" style={{ margin: 0 }} data-testid="sectors-empty">Shown once a sector has {sectorMin()} scored calls.</p>
              ) : (
                <div className={styles.meters} data-testid="sectors">
                  {p.sectors.map((s) => <Meter key={s.sector} label={s.sector} right={s.right} scored={s.scored} />)}
                </div>
              )}
            </section>
          </div>

          <section className="open-section" data-testid="profile-calls">
            <h2 className="section-title">Recent calls</h2>
            <p className={lb.note}>Calls on today&rsquo;s pick show once the day is over.</p>
            <VoteTable votes={p.recent} premium={v.premium} />
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

