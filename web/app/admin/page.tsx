import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StreamIcons } from "@/components/StreamIcons";
import { canBeStreamer, isAdminEmail, isPaying, planLabel } from "@/lib/access";
import { allPosts } from "@/lib/adminBlog";
import { dataFreshness, jobHealth, listInvites, listUsers, userCounts } from "@/lib/admin";
import { formatDate } from "@/lib/format";
import { type ReportedName, reportedNames } from "@/lib/nameReports";
import { PREVIEWS } from "@/lib/preview";
import { streamsOf } from "@/lib/streams";
import { getRealViewer, getViewer, signupsOpen } from "@/lib/viewer";
import { addInvite, decideReportedName, removeInvite, setApproved, setPremiumOverride, setSignupsOpen, toggleStreamer } from "./actions";
import styles from "./admin.module.css";
import { viewAs } from "./previewActions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin", robots: { index: false } };

function ago(iso: string | null): string {
  if (!iso) return "—";
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 2) return "just now";
  if (mins < 120) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function Toggle({ action, userId, value, on, off, label }: {
  action: (f: FormData) => Promise<void>; userId: string; value: boolean; on: string; off: string; label: string;
}) {
  return (
    <form action={action} className={styles.inline}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="value" value={String(!value)} />
      <button type="submit" className={styles.button} aria-label={label}>{value ? on : off}</button>
    </form>
  );
}

const REPORTERS_SHOWN = 5;

/** One reported name (SPEC §5.11): what is wrong with it, who says so, and the decision. */
function Reported({ r }: { r: ReportedName }) {
  const reasons = !r.impersonation ? "Offensive"
    : `${r.offensive ? "Offensive, and pretends" : "Pretends"} to be someone else`;
  const total = r.offensive + r.impersonation;
  const more = r.reporters.length - REPORTERS_SHOWN;
  return (
    <li data-testid="reported-name">
      <div>
        <Link href={`/admin/users/${encodeURIComponent(r.userId)}`} className={styles.reportedName}>{r.name}</Link>
        <p>
          {reasons} · {total === 1 ? "1 report" : `${total} reports`} · {ago(r.lastAt)} · by{" "}
          {r.reporters.slice(0, REPORTERS_SHOWN).map((b, i) => (
            <span key={b.userId}>{i > 0 && ", "}<Link href={`/admin/users/${encodeURIComponent(b.userId)}`}>{b.name}</Link></span>
          ))}
          {more > 0 && ` and ${more} more`}
        </p>
        {r.now && <p>They have changed it since: they now show as {r.now}.</p>}
      </div>
      <form action={decideReportedName} className={styles.actionsRow}>
        <input type="hidden" name="userId" value={r.userId} />
        <input type="hidden" name="name" value={r.name} />
        {!r.now && (
          <button type="submit" name="outcome" value="removed" className={styles.dangerButton} aria-label={`Remove the name ${r.name}`}>Remove the name</button>
        )}
        <button type="submit" name="outcome" value="kept" className={styles.button} aria-label={`${r.now ? "Dismiss the reports of" : "Keep the name"} ${r.name}`}>
          {r.now ? "Dismiss" : "Keep the name"}
        </button>
      </form>
    </li>
  );
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; deleted?: string }> }) {
  const v = await getRealViewer();
  if (!v.admin) notFound();
  const { preview } = await getViewer();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const deleted = sp.deleted?.slice(0, 200);
  const [counts, open, invites, users, jobs, fresh, posts, reported] = await Promise.all([
    userCounts(), signupsOpen(), listInvites(), listUsers(q), jobHealth(), dataFreshness(), allPosts(), reportedNames(),
  ]);
  const streams = await streamsOf(users.map((u) => u.userId));
  const drafts = posts.filter((p) => p.status === "draft").length;
  const tiles: [string, number][] = [
    ["Accounts", counts.total], ["Paying members", counts.paying], ["Free access", counts.free_access],
    ["Streamers", counts.streamers],
    ["Waiting approval", counts.waiting], ["New this week", counts.new_7d], ["Robot players", counts.bots],
  ];
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.titleRow}>
          <h1 className="page-title">Admin</h1>
          <div className={styles.actionsRow}>
            <Link href="/admin/lifestyle" className={styles.button}>Lifestyle</Link>
            <Link href="/admin/articles" className={styles.primary}>Articles{drafts ? ` (${drafts} draft${drafts > 1 ? "s" : ""})` : ""}</Link>
          </div>
        </div>
        <p className={`muted ${styles.sub}`}>Accounts, invitations, articles and the nightly data.</p>

        <div className={styles.tiles} data-testid="admin-counts">
          {tiles.map(([label, n]) => (
            <div key={label} className={styles.tile}>
              <div className={styles.tileValue}>{n}</div>
              <div className={styles.tileLabel}>{label}</div>
            </div>
          ))}
        </div>

        <section className="open-section" data-testid="reported-names">
          <h2 className="section-title">Reported names{reported?.length ? ` (${reported.length})` : ""}</h2>
          {reported === null ? <p className="muted" style={{ margin: 0 }}>Reports start after the next nightly update.</p>
            : reported.length === 0 ? <p className="muted" style={{ margin: 0 }}>No name is waiting for you.</p> : (
              <>
                <p className="muted" style={{ marginTop: 0 }}>
                  A removed name is replaced by the player&rsquo;s number, and nobody can pick it again.
                </p>
                <ul className={styles.reports}>
                  {reported.map((r) => <Reported key={`${r.userId} ${r.name}`} r={r} />)}
                </ul>
              </>
            )}
        </section>

        <section className="open-section">
          <h2 className="section-title">See the site as</h2>
          <form action={viewAs} className={styles.views} data-testid="view-as">
            <input type="hidden" name="go" value="home" />
            {PREVIEWS.map((p) => (
              <button key={p.kind} type="submit" name="as" value={p.kind} aria-pressed={p.kind === preview} className={styles.view}>
                {p.label} <span>{p.hint}</span>
              </button>
            ))}
          </form>
          <p className={`muted ${styles.viewsNote}`}>
            In the signed-in views you keep your own name, votes and level, and your votes really count.
            Payments are off. A bar at the bottom of every page lets you switch view, come back here or stop.
          </p>
        </section>

        <section className="open-section">
          <h2 className="section-title">Sign-ups</h2>
          <div className={styles.row}>
            <p style={{ margin: 0 }} data-testid="signups-state">
              {open
                ? "Open: anyone who creates an account may subscribe."
                : "Invitation only: new accounts wait for approval before they may subscribe."}
            </p>
            <form action={setSignupsOpen}>
              <input type="hidden" name="open" value={String(!open)} />
              <button type="submit" className={styles.primary}>{open ? "Close sign-ups" : "Open sign-ups"}</button>
            </form>
          </div>
        </section>

        <section className="open-section">
          <h2 className="section-title">Invitations</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            An invited email is approved when it signs up, or at once if it already has an account.
          </p>
          <form action={addInvite} className={styles.row}>
            <label htmlFor="invite-email" className="visually-hidden">Email to invite</label>
            <input id="invite-email" name="email" type="email" required placeholder="name@example.com" className={styles.input} />
            <button type="submit" className={styles.primary}>Invite</button>
          </form>
          {invites.length > 0 && (
            <ul className={styles.invites} data-testid="invites">
              {invites.map((i) => (
                <li key={i.email}>
                  <span>{i.email} <span className="muted">· {ago(i.invitedAt)}</span></span>
                  <form action={removeInvite}>
                    <input type="hidden" name="email" value={i.email} />
                    <button type="submit" className={styles.button} aria-label={`Remove invitation for ${i.email}`}>Remove</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="open-section">
          <h2 className="section-title">Users</h2>
          {deleted && <p className={styles.flash} role="status">Deleted the account of {deleted}.</p>}
          <form className={styles.row} style={{ marginBottom: 12 }}>
            <label htmlFor="user-q" className="visually-hidden">Search users</label>
            <input id="user-q" name="q" defaultValue={q} placeholder="Search by email or name" className={styles.input} />
            <button type="submit" className={styles.button}>Search</button>
          </form>
          <div className={styles.scroll}>
            <table className={styles.table} data-testid="users">
              <thead>
                <tr>
                  <th scope="col">Email</th><th scope="col">Plan</th><th scope="col">Renews</th>
                  <th scope="col">Joined</th><th scope="col">Last seen</th>
                  <th scope="col">Streamer</th><th scope="col">Approved</th><th scope="col">Free access</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 && (
                  <tr><td colSpan={8} className="muted">{q ? "No match." : "No accounts yet."}</td></tr>
                )}
                {users.map((u) => (
                  <tr key={u.userId} data-email={u.email}>
                    <td className={styles.email}>
                      <Link href={`/admin/users/${encodeURIComponent(u.userId)}`} data-testid="user-link">{u.email}</Link>
                      <StreamIcons links={streams.get(u.userId)} name={u.email} />
                      {u.suspendedAt && <> <span className={styles.suspended}>Suspended</span></>}
                      {u.name && <div className="muted">{u.name}</div>}
                    </td>
                    <td><span className={styles.badge}>{planLabel(u, isAdminEmail(u.email, process.env.ADMIN_EMAILS))}</span></td>
                    <td>{isPaying(u) && u.currentPeriodEnd ? formatDate(u.currentPeriodEnd.slice(0, 10)) : "—"}</td>
                    <td>{formatDate(u.createdAt.slice(0, 10))}</td>
                    <td>{ago(u.lastSeenAt)}</td>
                    <td>
                      {u.streamer || canBeStreamer(u, streams.get(u.userId)?.length ?? 0, isAdminEmail(u.email, process.env.ADMIN_EMAILS))
                        ? <Toggle action={toggleStreamer} userId={u.userId} value={u.streamer} on="On · remove" off="Switch"
                            label={`${u.streamer ? "End the Streamer plan of" : "Switch to Streamer:"} ${u.email}`} />
                        : "—"}
                    </td>
                    <td>
                      <Toggle action={setApproved} userId={u.userId} value={u.approved}
                        on="Yes · revoke" off="Approve" label={`${u.approved ? "Revoke approval for" : "Approve"} ${u.email}`} />
                    </td>
                    <td>
                      <Toggle action={setPremiumOverride} userId={u.userId} value={u.premiumOverride}
                        on="On · remove" off="Grant" label={`${u.premiumOverride ? "Remove free access for" : "Grant free access to"} ${u.email}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="open-section">
          <h2 className="section-title">Data health</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Latest price session: <strong>{fresh.latestSession ? formatDate(fresh.latestSession) : "—"}</strong>
            {" · "}Latest stored pick: <strong>{fresh.latestPick ? formatDate(fresh.latestPick) : "—"}</strong>
          </p>
          <div className={styles.scroll}>
            <table className={styles.table} data-testid="job-health">
              <thead>
                <tr><th scope="col">Job</th><th scope="col">Last run</th><th scope="col">Status</th><th scope="col">Failed (7 days)</th><th scope="col">Last error</th></tr>
              </thead>
              <tbody>
                {jobs.length === 0 && <tr><td colSpan={5} className="muted">No runs recorded.</td></tr>}
                {jobs.map((j) => (
                  <tr key={j.job}>
                    <td>{j.job}</td>
                    <td>{ago(j.startedAt)}</td>
                    <td className={j.status === "failed" ? styles.bad : undefined}>{j.status}</td>
                    <td className={j.failures7d > 0 ? styles.bad : undefined}>{j.failures7d}</td>
                    <td className={styles.error}>{j.status === "failed" || j.status === "partial" ? (j.error ?? "").slice(0, 200) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
