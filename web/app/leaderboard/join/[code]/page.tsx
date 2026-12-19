import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { MAX_MEMBERS } from "@/lib/boardRules";
import { boardByCode, isMember } from "@/lib/privateBoards";
import { getViewer } from "@/lib/viewer";
import { JoinButton } from "./JoinButton";
import styles from "../../leaderboard.module.css";

// A private leaderboard's join link (SPEC §5.11): shows the board and a Join button; joining
// takes a click, never just opening the link. Not indexed.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join a private leaderboard", robots: { index: false, follow: false } };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const v = await getViewer();
  if (!v.accounts) notFound();
  const { code } = await params;
  const board = await boardByCode(code);
  const here = `/leaderboard/join/${code}`;
  const member = board && v.user ? await isMember(v.user.id, board.id) : false;
  return (
    <>
      <SiteHeader />
      <main className="container">
        <section className={`card ${styles.join}`} data-testid="join-page">
          {!board ? (
            <>
              <h1 className={styles.heading}>Link not valid</h1>
              <p className={styles.intro}>This join link does not work any more. Ask the leaderboard&rsquo;s owner for a new one.</p>
              <Link href="/leaderboard">Go to the leaderboard</Link>
            </>
          ) : (
            <>
              <p className={styles.eyebrow}>Private leaderboard</p>
              <h1 className={styles.heading}>{board.name}</h1>
              <p className={styles.intro}>
                By {board.owner} · {board.members} of {MAX_MEMBERS} members. Members compare their
                up-or-down calls on the stock of the day, by season and lifetime.
              </p>
              {member ? (
                <Link href={`/leaderboard?b=${board.id}`} className={styles.primary}>You are in: see the scores</Link>
              ) : v.user ? (
                <JoinButton code={code} />
              ) : (
                <div className={styles.cta}>
                  <Link href={`/auth/sign-up?next=${encodeURIComponent(here)}`} className={styles.primary}>Register to join</Link>
                  <Link href={`/auth/sign-in?next=${encodeURIComponent(here)}`} className={styles.secondary}>Log in</Link>
                </div>
              )}
            </>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
