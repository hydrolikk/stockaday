import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { canBeStreamer, isPaying, planLabel } from "@/lib/access";
import { formatDate } from "@/lib/format";
import { displayName } from "@/lib/nickname";
import { PLATFORM_LABEL, channelUrl } from "@/lib/streamRules";
import { picturesOf } from "@/lib/streamPictures";
import { myStreams } from "@/lib/streams";
import { protectedAccount, userDetail } from "@/lib/userAdmin";
import { TITLE_MAX } from "@/lib/userAdminRules";
import { getRealViewer } from "@/lib/viewer";
import { MAX_LEVEL, formatXp, levelFor, levelStart } from "@/lib/xp";
import { setApproved, setPremiumOverride } from "../../actions";
import { AdminForm } from "../AdminForm";
import {
  deleteAction, levelAction, removePictureAction, renameAction, signOutAction, streamerAction, suspendAction, titleAction,
} from "../actions";
import styles from "../../admin.module.css";

// One user, for the admin (SPEC §5.6): who they are, their plan and activity, and the tools.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "User · Admin", robots: { index: false } };

const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : "—");

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const v = await getRealViewer();
  if (!v.admin || !v.user) notFound();
  const d = await userDetail(decodeURIComponent((await params).id));
  if (!d) notFound();
  const a = d.account;
  const isAdmin = protectedAccount(a.email);
  const self = a.userId === v.user.id;
  const level = levelFor(d.xp);
  const name = displayName(d.nickname, d.playerNo);
  const id = a.userId;
  const [channels, pictures] = await Promise.all([myStreams(id), a.streamer ? picturesOf(id) : null]);

  const facts: [string, React.ReactNode][] = [
    ["Email", a.email],
    ["Sign-in name", a.name ?? "—"],
    ["Leaderboard name", <Link key="n" href={`/player/${d.playerNo}`}>{name}</Link>],
    ["Type", planLabel(a, isAdmin)],
    ["Renews", isPaying(a) && a.currentPeriodEnd ? day(a.currentPeriodEnd) : "—"],
    ["Stripe customer", a.stripeCustomerId
      ? <a key="s" href={`https://dashboard.stripe.com/customers/${encodeURIComponent(a.stripeCustomerId)}`} target="_blank" rel="noreferrer">{a.stripeCustomerId}</a>
      : "—"],
    ["Channels", channels.length ? channels.map((c, i) => (
      <span key={c.platform}>
        {i > 0 && " · "}
        <a href={channelUrl(c)} target="_blank" rel="nofollow noopener noreferrer">{PLATFORM_LABEL[c.platform]}: {c.channel}</a>
      </span>
    )) : "—"],
    ["Joined", day(a.createdAt)],
    ["Last seen", day(a.lastSeenAt)],
    ["Level", `${level.level} · ${a.customTitle ?? level.name}`],
    ["XP", `${formatXp(d.xp)}${d.adjustment ? ` (adjusted ${d.adjustment > 0 ? "+" : "−"}${Math.abs(d.adjustment).toLocaleString("en-US")})` : ""}`],
    ["Votes", `${d.votes.week} for 1 week · ${d.votes.quarter} for 90 days`],
    ["Last vote", day(d.votes.last)],
    ["Private leaderboards", `owns ${d.boards.owned} · member of ${d.boards.member}`],
    ["Watchlist", `${d.watched} stocks`],
  ];

  return (
    <>
      <SiteHeader />
      <main className="container">
        <p className={styles.crumbs}><Link href="/admin">Admin</Link> › Users</p>
        <div className={styles.titleRow}>
          <h1 className="page-title" data-testid="admin-user-name">{name}</h1>
          {a.suspendedAt && <span className={styles.suspended} data-testid="suspended-badge">Suspended {day(a.suspendedAt)}</span>}
        </div>

        <section className="open-section">
          <dl className={styles.facts} data-testid="user-facts">
            {facts.map(([k, val]) => <div key={k}><dt>{k}</dt><dd>{val}</dd></div>)}
          </dl>
          {a.suspendedReason && <p className="muted" style={{ marginBottom: 0 }}>Suspension reason: {a.suspendedReason}</p>}
        </section>

        <div className={styles.tools}>
          <section className={`open-section ${styles.tool}`}>
            <h2 className="section-title">Name and title</h2>
            <p>The name shows on the leaderboards and the profile. Empty restores “{displayName(null, d.playerNo)}”.</p>
            <AdminForm action={renameAction} userId={id} testId="rename-form">
              <label htmlFor="nickname" className="visually-hidden">Leaderboard name</label>
              <input key={d.nickname ?? ""} id="nickname" name="nickname" defaultValue={d.nickname ?? ""} maxLength={40} className={styles.input} placeholder={displayName(null, d.playerNo)} />
              <button type="submit" className={styles.button}>Save name</button>
            </AdminForm>
            <AdminForm action={titleAction} userId={id} testId="title-form">
              <label htmlFor="title" className="visually-hidden">Custom title</label>
              <input key={a.customTitle ?? ""} id="title" name="title" defaultValue={a.customTitle ?? ""} maxLength={TITLE_MAX} className={styles.input} placeholder={`${level.name} (from level)`} />
              <button type="submit" className={styles.button}>Save title</button>
            </AdminForm>
          </section>

          <section className={`open-section ${styles.tool}`}>
            <h2 className="section-title">Level</h2>
            <p>Sets their XP to the start of a level with an adjustment that stays through the nightly XP rebuild. New XP keeps adding to it.</p>
            <AdminForm action={levelAction} userId={id} testId="level-form">
              <label htmlFor="level" className="visually-hidden">Level</label>
              <select key={level.level} id="level" name="level" defaultValue={level.level} className={styles.select}>
                {Array.from({ length: MAX_LEVEL }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>Level {n} · {levelFor(levelStart(n)).name} · {formatXp(levelStart(n))}</option>
                ))}
              </select>
              <button type="submit" className={styles.button}>Set level</button>
            </AdminForm>
            {d.adjustment !== null && (
              <AdminForm action={levelAction} userId={id}>
                <input type="hidden" name="clear" value="1" />
                <button type="submit" className={styles.button}>Remove the adjustment</button>
              </AdminForm>
            )}
          </section>

          {!isAdmin && (
            <section className={`open-section ${styles.tool}`} data-testid="streamer-tool">
              <h2 className="section-title">Streamer plan</h2>
              <p>
                {a.streamer ? "They have everything members have, without paying. It ends if they unlink their last channel, and their stream pictures are deleted."
                  : isPaying(a) ? "They pay for a membership. Once it ends, you can switch them to Streamer if they have a linked channel."
                  : channels.length ? "They linked a channel, which they proved is theirs by signing in to it. As a streamer they get everything members have, without paying."
                  : "They have no linked channel yet. Once they link their Twitch or Kick channel on their account page, you can switch them here."}
              </p>
              {(a.streamer || canBeStreamer(a, channels.length, isAdmin)) && (
                <AdminForm action={streamerAction} userId={id} testId="streamer-form">
                  <input type="hidden" name="on" value={a.streamer ? "0" : "1"} />
                  <button type="submit" className={styles.button}>{a.streamer ? "End the Streamer plan" : "Switch to Streamer"}</button>
                </AdminForm>
              )}
              {pictures?.map((p) => (
                <div key={p.side} className={styles.streamPicture} data-testid={`admin-picture-${p.side}`}>
                  <a href={`/api/stream-picture/${p.side}?user=${encodeURIComponent(id)}&v=${p.version}`} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a private file, already small */}
                    <img src={`/api/stream-picture/${p.side}?user=${encodeURIComponent(id)}&v=${p.version}`} alt={`Their ${p.side} picture`} />
                  </a>
                  <AdminForm action={removePictureAction} userId={id}>
                    <input type="hidden" name="side" value={p.side} />
                    <button type="submit" className={styles.button}>Remove the {p.side} picture</button>
                  </AdminForm>
                </div>
              ))}
            </section>
          )}

          <section className={`open-section ${styles.tool}`}>
            <h2 className="section-title">Access</h2>
            <p>
              {isAdmin ? "Admins are set by ADMIN_EMAILS and are never suspended or deleted here."
                : "Free access makes them a member without paying; a paid plan comes only from Stripe. A suspended player is signed out, cannot sign in, vote or use member pages, and is hidden from the leaderboards and profiles."}
            </p>
            {!isAdmin && (
              <div className={styles.actionsRow} style={{ marginBottom: 10 }}>
                <form action={setPremiumOverride}>
                  <input type="hidden" name="userId" value={id} />
                  <input type="hidden" name="value" value={String(!a.premiumOverride)} />
                  <button type="submit" className={styles.button} data-testid="free-access">
                    {a.premiumOverride ? "Remove free access" : "Give free access (member)"}
                  </button>
                </form>
                <form action={setApproved}>
                  <input type="hidden" name="userId" value={id} />
                  <input type="hidden" name="value" value={String(!a.approved)} />
                  <button type="submit" className={styles.button}>{a.approved ? "Revoke approval" : "Approve"}</button>
                </form>
              </div>
            )}
            {!isAdmin && (a.suspendedAt ? (
              <AdminForm action={suspendAction} userId={id} testId="suspend-form">
                <input type="hidden" name="lift" value="1" />
                <button type="submit" className={styles.button}>Lift the suspension</button>
              </AdminForm>
            ) : (
              <AdminForm action={suspendAction} userId={id} testId="suspend-form">
                <label htmlFor="reason" className="visually-hidden">Reason</label>
                <input id="reason" name="reason" maxLength={200} className={styles.input} placeholder="Reason (optional, they see it)" />
                <button type="submit" className={styles.dangerButton}>Suspend</button>
              </AdminForm>
            ))}
            {!self && (
              <AdminForm action={signOutAction} userId={id} testId="signout-form">
                <button type="submit" className={styles.button}>Sign out everywhere</button>
              </AdminForm>
            )}
          </section>

          {!isAdmin && (
            <section className={`open-section ${styles.tool} ${styles.dangerZone}`}>
              <h2 className="section-title">Delete account</h2>
              <p>
                Cancels any subscription at once, removes the sign-in, and deletes their votes, XP,
                private leaderboards and watchlist. This cannot be undone.
              </p>
              <AdminForm action={deleteAction} userId={id} testId="delete-form">
                <label htmlFor="confirm" className="visually-hidden">Type the email to confirm</label>
                <input id="confirm" name="confirm" autoComplete="off" className={styles.input} placeholder={`Type ${a.email}`} />
                <button type="submit" className={styles.dangerButton}>Delete for good</button>
              </AdminForm>
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
