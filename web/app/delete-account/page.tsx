import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Contact, LegalPage } from "@/components/LegalPage";
import styles from "@/components/LegalPage.module.css";
import { legalInfo } from "@/lib/legal";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = {
  title: "Delete your account",
  description: "How to delete your Stock A Day account, what is deleted and what is kept.",
  alternates: { canonical: "/delete-account" },
};

// SPEC §5.6: how to delete an account, for anyone, signed in or not. Open even while the rest of the
// site needs the password (proxy.ts), and the page someone lands on once their account is gone.
export default async function DeleteAccountPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const v = await getViewer();
  if (!v.accounts) redirect("/");
  const { operator } = legalInfo();
  const deleted = !!(await searchParams).done && !v.user;
  return (
    <LegalPage
      title={deleted ? "Your account is deleted" : "Delete your account"}
      intro={deleted ? (
        <p className={styles.callout} role="status" data-testid="flash">
          You are signed out, and logging in no longer works. This is what was deleted, and what is
          kept. Thanks for playing.
        </p>
      ) : (
        <>
          <p>
            You can delete your Stock A Day account yourself, on this website, at any time. It happens
            at once and cannot be undone.
          </p>
          <p>
            <Link
              href={v.user ? "/account#delete" : "/auth/sign-in?next=%2Faccount%23delete"}
              className={styles.button} data-testid="delete-link"
            >
              {v.user ? "Go to Delete account" : "Log in to delete your account"}
            </Link>
          </p>
        </>
      )}
    >
      {!deleted && (
        <>
          <h2>How to do it</h2>
          <ol>
            <li>Log in the way you usually do.</li>
            <li>Open <Link href="/account">your account page</Link>. &ldquo;Delete account&rdquo; is at the bottom.</li>
            <li>Press &ldquo;Delete my account&rdquo;, type your email address to confirm, and press
              &ldquo;Delete for good&rdquo;. If you logged in more than a day ago, you are asked to log in
              again first.</li>
          </ol>
          <p>
            If you cannot log in, or your account is suspended, write to <Contact /> from the account&rsquo;s
            email address. We will delete it for you and answer within 30 days.
          </p>
        </>
      )}

      <h2>What is deleted, at once</h2>
      <ul>
        <li>Your sign-in: your email address, name and password, and the link to your Google account if you use it.</li>
        <li>Your votes, XP, level, achievements, leaderboard name and public player page.</li>
        <li>The private leaderboards you created, for all their members, and your place in others.</li>
        <li>Your watchlist, your notification settings, your linked Twitch and Kick channels and your stream pictures.</li>
        <li>The reports you made of other players&rsquo; names, and those about yours.</li>
        <li>The list of players you blocked, and your place on other players&rsquo; lists.</li>
        <li>Your membership, if you have one: it is cancelled and you are not charged again.</li>
      </ul>

      <h2>What is kept</h2>
      <ul>
        <li>If you ever paid: the billing records, at Stripe, our payment processor, for as long as tax
          law requires (often 6 to 10 years).</li>
        <li>Our database keeps a short history of its changes, so that we can repair it after a
          mistake. Your data leaves it within 7 days.</li>
        <li>Error reports for up to 90 days. They are set up not to include your account details.</li>
        <li>Emails you sent us. Ask, and we delete them too.</li>
      </ul>
      <p>
        The <Link href="/privacy">privacy policy</Link> says more about each. The site is run
        by {operator}; questions go to <Contact />.
      </p>
    </LegalPage>
  );
}
