import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LevelCard } from "@/components/Level";
import { AchievementGrid } from "@/components/Achievements";
import { AchievementUnlocked } from "@/components/AchievementUnlocked";
import { LevelUp } from "@/components/LevelUp";
import { achievementsFor } from "@/lib/achievementStats";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { VerifyEmail } from "@/components/VerifyEmail";
import { isPaying, maySubscribe, planLabel } from "@/lib/access";
import { recentSignIn } from "@/lib/deletionRules";
import { formatDate } from "@/lib/format";
import { blockedPlayers } from "@/lib/blocks";
import { requestOrigin } from "@/lib/origin";
import { myBoards } from "@/lib/privateBoards";
import { todayUtc } from "@/lib/picks";
import { emailVerifiedNow, fakeAuth } from "@/lib/session";
import { billingConfigured } from "@/lib/stripe";
import { myStreams, streamClient } from "@/lib/streams";
import { PLATFORMS } from "@/lib/streamRules";
import { picturesOf } from "@/lib/streamPictures";
import { getViewer, signupsOpen } from "@/lib/viewer";
import { playerName, playerStreaks, playerXp } from "@/lib/votes";
import { openBillingPortal, startCheckout } from "./actions";
import styles from "./account.module.css";
import { BlockedPlayers } from "./BlockedPlayers";
import { DeleteAccount } from "./DeleteAccount";
import { NicknameForm } from "./NicknameForm";
import { PrivateBoards } from "./PrivateBoards";
import { SignOutButton } from "./SignOutButton";
import { Streaming } from "./Streaming";
import { StreamPictures } from "./StreamPictures";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ checkout?: string; verified?: string; verify?: string; stream?: string }> }) {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  if (!v.user || !v.account) redirect("/auth/sign-in?next=/account");
  const a = v.account;
  const { checkout, verified: justVerified, verify, stream } = await searchParams;
  const verified = await emailVerifiedNow(v.user);
  const canSubscribe = !v.premium && billingConfigured() && maySubscribe(a, await signupsOpen(), v.admin)
    && (verified || v.admin);
  const achievements = await achievementsFor(a.userId, todayUtc()); // first: it may award XP
  const [player, xp, streaks, boards, origin, streams, pictures, blocked] = await Promise.all([
    playerName(a.userId), playerXp(a.userId), playerStreaks(a.userId, todayUtc()), myBoards(a.userId),
    requestOrigin(), myStreams(a.userId), a.streamer ? picturesOf(a.userId) : null,
    blockedPlayers(a.userId),
  ]);
  const earned = achievements.filter((x) => x.earned);
  const renews = isPaying(a) && a.currentPeriodEnd ? formatDate(a.currentPeriodEnd.slice(0, 10)) : null;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <div className={styles.page}>
          <h1 className={`page-title ${styles.heading}`}>Your account</h1>
          {checkout === "success" && (
            <p className={styles.notice} role="status">
              {v.premium ? "Welcome aboard: every stock is now open to you." : "Thanks! Your payment is being confirmed; refresh in a moment."}
            </p>
          )}
          {checkout === "preview" && v.preview && (
            <p className={styles.notice} role="status" data-testid="flash">
              Stripe opens here for a real visitor. Payments are off while you preview the site.
            </p>
          )}
          {justVerified && verified && (
            <p className={styles.notice} data-testid="flash">Thanks, your email address is confirmed. <Link href="/#vote">Vote on today&rsquo;s stock</Link></p>
          )}
          {verify && !verified && (
            <p className={styles.notice} data-testid="flash">Confirm your email address first, then you can become a member.</p>
          )}
          {!verified && <VerifyEmail email={a.email} fake={fakeAuth()} neon={process.env.NEON_AUTH_BASE_URL ?? null} />}
          {!v.premium && !maySubscribe(a, await signupsOpen(), v.admin) && (
            <p className={styles.notice} data-testid="waitlist">
              Memberships are invitation-only for now, and you are on the waiting list. Once you are
              approved, a &ldquo;Become a member&rdquo; button shows here.
            </p>
          )}
          <dl className={styles.rows}>
            <dt>Email</dt><dd>{a.email} <span className="muted" style={{ fontWeight: 400 }}>{verified ? "(confirmed)" : "(not confirmed)"}</span></dd>
            <dt>Plan</dt><dd data-testid="plan">{planLabel(a, v.admin)}</dd>
            {renews && (<><dt>Renews</dt><dd>{renews}</dd></>)}
            <dt>Member since</dt><dd>{formatDate(a.createdAt.slice(0, 10))}</dd>
          </dl>
          <div className={styles.actions}>
            {canSubscribe && (
              <form action={startCheckout}>
                <button type="submit" className={styles.primary}>Become a member</button>
              </form>
            )}
            {a.stripeCustomerId && (
              <form action={openBillingPortal}>
                <button type="submit" className={styles.secondary}>Manage billing</button>
              </form>
            )}
            {v.premium && <Link href="/past-picks" className={styles.secondary}>Past picks</Link>}
            {a.notifications && <Link href="/notifications" className={styles.secondary}>Notifications</Link>}
            <SignOutButton fake={fakeAuth()} className={styles.secondary} />
          </div>
          <NicknameForm nickname={player.nickname} fallback={player.fallback} confirmed={verified} />
          <Streaming
            links={streams} enabled={PLATFORMS.filter((p) => streamClient(p))} result={stream} name={player.name}
            plan={planLabel(a, v.admin) === "Streamer"}
          />
          {pictures && <StreamPictures pictures={pictures} shown={a.showPictures} />}
          <section className="open-section" id="level" aria-labelledby="level-heading">
            <h2 id="level-heading" className="section-title">Your level</h2>
            <LevelCard xp={xp} streaks={streaks} rulesHref="/leaderboard?h=xp#levels" title={player.title} />
          </section>
          <section className="open-section" id="achievements" aria-labelledby="achievements-heading">
            <h2 id="achievements-heading" className="section-title">Achievements</h2>
            <p className="muted" style={{ margin: "-4px 0 12px", fontSize: "0.9rem" }} data-testid="achievement-count">
              {earned.length} of {achievements.length} earned. Badge colours: white easy, yellow medium, pink
              hard, purple super hard. Each is worth XP once: 25, 75, 200 or 500 by difficulty. Other players see the ones you have earned on your profile.
            </p>
            <AchievementGrid states={achievements} />
          </section>
          <PrivateBoards boards={boards} origin={origin} />
          <BlockedPlayers players={blocked} />
          {!v.admin && (
            <DeleteAccount
              email={a.email} paying={isPaying(a)} recent={recentSignIn(v.user.sessionStart)} fake={fakeAuth()}
            />
          )}
          <LevelUp xp={xp} />
          <AchievementUnlocked earned={earned.map((x) => ({ code: x.achievement.code, name: x.achievement.name }))} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
