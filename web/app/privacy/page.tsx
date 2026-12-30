import type { Metadata } from "next";
import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";
import { legalInfo } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Stock A Day collects, why, who processes it and how long it is kept.",
  alternates: { canonical: "/privacy" },
};

// SPEC §5.8. Keep this page true to what the code does: when a new service or cookie is added,
// update it in the same change.
export default function Privacy() {
  const { operator } = legalInfo();
  return (
    <LegalPage
      title="Privacy policy"
      intro={
        <p>
          This policy explains what personal data Stock A Day collects, why, and what you can
          do about it. The site is run by {operator}, who is responsible for this data. We collect as
          little as we can, we do not sell it, and we do not show ads.
        </p>
      }
    >
      <h2>What we collect</h2>
      <ul>
        <li><strong>Your account:</strong> email address, the name you give (optional), and your
          password, which is stored only as a secure hash by our login provider. We also keep when
          the account was created, when you last visited and whether your email is confirmed.</li>
        <li><strong>Signing in with Google</strong>, if you choose it: Google tells us your name, email
          address, whether it is confirmed, your profile photo&rsquo;s address and the ID of your Google
          account. We ask for nothing else, never see your Google password, and cannot read your
          mail, contacts or files. Our login provider keeps these, with the sign-in keys Google
          issues for them, and we use them only to sign you in. We do not show your photo, and
          other players never see your name or email address.</li>
        <li><strong>Your membership:</strong> plan, status and renewal date, and the customer and
          subscription IDs that Stripe gives us. Card details go straight to Stripe; we never see
          or store them.</li>
        <li><strong>Your votes, XP and leaderboard name:</strong> each up-or-down vote you cast on the
          stock of the day, with its date, the leaderboard name you pick, and the XP and streaks
          we work out from your votes and their results. The leaderboard is public: it shows your
          leaderboard name (or a player number, until you pick one) with your right guesses,
          accuracy, XP, level and title. It never shows your email address or the name on your
          account. How the crowd voted is shown only as totals. Your public player page, linked from
          your name, shows your past calls with their results, your rankings, streaks and accuracy
          by season, sector and direction, the achievements you have earned, and the month you joined; a call shows only once its
          pick day is over. We also keep up to when you have seen the results of your calls, so the
          homepage shows each result to you once.</li>
        <li><strong>Private leaderboards:</strong> the name of a private leaderboard you create, its
          join link, who you invited and who is a member, and the private leaderboards you joined.
          Members of a private leaderboard see its members&rsquo; leaderboard names and scores, and
          anyone with the join link sees its name, its owner&rsquo;s leaderboard name and how many
          members it has.</li>
        <li><strong>Streaming channel:</strong> if you link your Twitch or Kick channel, its name
          and the platform&rsquo;s ID for it. You link it by signing in to Twitch or Kick, which tells
          us only who you are there; we use that once to read the channel and then cancel the
          access, so we keep no password or token. The channel&rsquo;s icon then shows publicly
          next to your leaderboard name and on your player page, linking to the channel. We may also
          use it to give you the free Streamer plan, which lasts while a channel is linked. Unlinking
          it, from your account page, deletes it.</li>
        <li><strong>Stream pictures:</strong> for players on the Streamer plan, up to two pictures you
          choose to show on the sides of the page. Your browser makes them smaller before sending
          them, which removes details such as where a photo was taken. Only your own screen shows
          them, and we can see them to check that they follow the terms. We delete them when you
          remove them, when your Streamer plan ends, or with your account.</li>
        <li><strong>Watchlist:</strong> for members, the stocks you add to your watchlist, when you
          added them and which ones you compare. Only you see it, and it is deleted with your
          account.</li>
        <li><strong>Notifications:</strong> which kinds you turned on or off, and how far you have read
          the list, so the bell knows what is new. The list itself is not stored: each time, it is
          worked out from your calls, XP, invitations and watchlist.</li>
        <li><strong>Usage statistics:</strong> pages viewed, referrer, country, browser and device
          type, counted by Vercel Web Analytics without cookies and without identifying you.</li>
        <li><strong>Error reports:</strong> when the site breaks, a report of the error with the page
          address, browser and device type. Reports are set up not to include your IP address,
          cookies or account details.</li>
        <li><strong>Moderation:</strong> if we suspend your account, when and the reason we give you;
          when we last signed your account out everywhere; and any custom title or level we set for
          you, which shows with your leaderboard name.</li>
        <li><strong>Name reports:</strong> when a player reports another&rsquo;s leaderboard name: who
          reported it, the name, what is wrong with it, when, and what we decided. Only we see who
          reported a name.</li>
        <li><strong>Blocked players:</strong> which players you blocked, and when, so that the site can
          hide them from you. We do not tell them.</li>
        <li><strong>Abuse protection:</strong> to limit repeated sign-in, search, vote, private leaderboard, watchlist, notification, stream picture, name report and player block attempts, we keep
          a one-way hash of your IP address and a counter for a few minutes. The hash cannot be
          turned back into the address, and it is deleted within a day.</li>
        <li><strong>Emails you send us</strong>, if you write to us.</li>
      </ul>
      <p>
        Stock pages also show public records about other people: the insider trades that a
        company&rsquo;s officers, directors and large owners reported to the SEC on Form 4, with
        their names and roles as published on SEC EDGAR. We copy them from EDGAR every night,
        keep them for about 13 months and show the last 12. To have an error corrected, write to
        us; the record itself stays public at the SEC.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run your account and membership: signing in, confirming your email, password resets,
          billing (performing our contract with you).</li>
        <li>To score your votes and show the leaderboard, which you join by voting, and the private
          leaderboards you create or join (performing our contract with you).</li>
        <li>To keep the site working and secure: error reports, rate limits and moderation (our
          legitimate interest in a reliable, safe service).</li>
        <li>To understand which pages are useful, in aggregate (legitimate interest).</li>
        <li>To meet legal duties, such as keeping billing records.</li>
      </ul>

      <h2>Cookies</h2>
      <p>
        We use only cookies the site needs: a sign-in cookie that keeps you logged in; while you
        sign in with Google, a short-lived cookie that checks that the answer is for you; while you
        link a Twitch or Kick channel, a cookie that lasts at most 10 minutes and checks that the
        answer from the platform is for you; while the site is in private testing, a cookie for the access password; and, for
        the site&rsquo;s own admins only, a cookie that remembers which kind of visitor they are seeing the
        site as. No advertising or
        tracking cookies, and no third-party trackers. Your display preferences (colour theme and
        chart type), the last level the site showed you and the achievements it has already
        announced (so it can say &ldquo;Level up!&rdquo; or &ldquo;Achievement unlocked!&rdquo; once) are kept in your browser&rsquo;s local storage and are never sent to us.
      </p>
      <p>
        The Lifestyle page links to shops such as Amazon and Booking.com, some through affiliate
        programs, and visitors without a membership may see one card marked &ldquo;Sponsored&rdquo;
        on stock pages and articles, linking to a research service such as Seeking Alpha or Simply
        Wall St through its affiliate program. We set no cookie and send them nothing about you; the
        link only says the visit came from us. The one thing loaded from a shop is the
        product pictures on the Lifestyle pages: your browser fetches them from the shop&rsquo;s image server, usually Amazon&rsquo;s, which
        sees your IP address like any website you visit, but no referrer from us. Once you click, the
        affiliate network that runs the link (such as Impact) and their site may set their own
        cookies to credit us, under their own privacy policies.
      </p>

      <h2>Who processes it for us</h2>
      <ul>
        <li><strong>Neon</strong>: our database and login service (accounts, passwords, sessions,
          and the emails with sign-in and reset codes). When you ask for a code, your browser asks
          Neon directly, so Neon sees your IP address and uses it to limit repeated requests.</li>
        <li><strong>Resend</strong>: delivers those emails, so it receives your email address and the
          message with its code.</li>
        <li><strong>Stripe</strong>: payments and invoices.</li>
        <li><strong>Vercel</strong>: hosting and page-view statistics.</li>
        <li><strong>Sentry</strong>: error reports.</li>
        <li><strong>Zoho</strong>: our mailbox (the emails you send us).</li>
      </ul>
      <p>
        When you choose to sign in with Google, Google signs you in on its own page and learns that
        you use this site; its own privacy policy applies to that sign-in. Nothing from Google loads
        on our pages. When you link a channel, Twitch (Twitch Interactive) or Kick (Kick Streaming) signs you in
        and tells us your channel; their own privacy policies apply to that sign-in.
      </p>
      <p>
        They act on our instructions and may process data in the United States and other countries,
        under safeguards such as standard contractual clauses. We only use services that must protect
        your data at least as well as this policy does. We share data with no one else, unless the
        law requires it.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Account data, votes, XP, leaderboard name and linked channels: until you delete your account, or we
          delete it under the terms; deleting it removes them, your sign-in and your watchlist at
          once. <Link href="/delete-account">How to delete your account</Link>. A private
          leaderboard: until its owner deletes it or the account; your membership: until you leave or are removed.</li>
        <li>Name reports: until the account that made the report, or the one it is about, is deleted.</li>
        <li>Blocked players: until you unblock them, or either account is deleted.</li>
        <li>Our database keeps a short history of its changes, so that we can repair it after a mistake: what
          you delete leaves it within 7 days.</li>
        <li>Billing records: as long as tax law requires (often 6 to 10 years), at Stripe.</li>
        <li>Error reports: up to 90 days. Rate-limit hashes: less than a day.</li>
      </ul>

      <h2>Your rights</h2>
      <p>
        Depending on where you live (for example under the GDPR in Europe, the UK GDPR, Canada&rsquo;s
        privacy laws or California&rsquo;s CCPA), you may ask to see, correct, export or delete your
        data, object to or restrict its use, and withdraw consent. You
        can <Link href="/delete-account">delete your account</Link> and its data yourself. For anything else, write
        to <Contact /> and we will answer within 30 days. You may also complain to your data protection authority.
      </p>

      <h2>Children</h2>
      <p>The site is not meant for anyone under 18, and we do not knowingly collect their data.</p>

      <h2>Changes</h2>
      <p>
        If we change this policy, the date at the top changes too. We will email members about any
        important change.
      </p>
    </LegalPage>
  );
}
