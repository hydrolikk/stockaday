import type { Metadata } from "next";
import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";
import { legalInfo } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The terms for using Stock A Day and its membership.",
  alternates: { canonical: "/terms" },
};

// SPEC §5.8. The operator, contact and governing law come from the environment (lib/legal.ts).
export default function Terms() {
  const { operator, jurisdiction } = legalInfo();
  return (
    <LegalPage
      title="Terms of use"
      intro={
        <p>
          These terms apply when you use Stock A Day (&ldquo;the site&rdquo;), run by {operator}{" "}
          (&ldquo;we&rdquo;). By using the site or creating an account, you agree to them. If you do
          not agree, please do not use the site.
        </p>
      }
    >
      <h2>1. What the site is</h2>
      <p>
        The site features one stock a day and shows its price history, filings, news headlines,
        statistics and analytics. It is provided for information and education only.{" "}
        <strong>It is not investment advice</strong>; see the <Link href="/disclaimer">disclaimer</Link>,
        which is part of these terms.
      </p>

      <h2>2. Accounts</h2>
      <ul>
        <li>You must be at least 18, or the age of majority where you live, to create an account.</li>
        <li>Give a real email address and keep your password to yourself. You are responsible for
          what happens under your account.</li>
        <li>One account per person. Accounts are personal and may not be shared or resold.</li>
        <li>You can <Link href="/delete-account">delete your account</Link> at any time from your account
          page, or by writing to <Contact />. A membership ends with it, at once.</li>
        <li>Registered users with a confirmed email address may vote on whether the stock of the day will close higher or lower a
          week later, and 90 days later. The <Link href="/leaderboard">leaderboard</Link> is a game: there are no prizes,
          and votes are not investment advice. A vote cannot be changed once cast. Pick a
          leaderboard name that is not offensive and does not pass for someone else. We refuse names
          with offensive words, and may change or remove others that break this; you can report one,
          or block the player so that you no longer see them, from the player&rsquo;s page. We may also void votes made by abuse, such as several accounts
          for one person. The leaderboard also has robot players, marked with a robot icon: they
          are automated accounts, and rank and count in the crowd&rsquo;s totals like everyone else.</li>
        <li>Votes earn XP, levels and titles. They are part of the game only: they have no money
          value, cannot be bought, sold or transferred, and a membership gives none. We may change
          how XP is earned and recompute everyone&rsquo;s XP, and remove XP gained by abuse. XP ends
          with the account.</li>
        <li>Any registered user may create one private leaderboard and be in up to 10 others, of up
          to 500 members each. Its owner chooses its name (the same rules as leaderboard names, and
          it must not pass for this site), who is invited, and may remove members, reset its join
          link or delete it at any time. Anyone who has the join link can join, so share it only
          where you mean to. We may rename or delete a private leaderboard that breaks these terms.</li>
      </ul>

      <h2>3. Membership and billing</h2>
      <ul>
        <li>Free visitors see the stock of the day. A paid membership opens every stock page, past
          picks, search, the screener and the watchlist. The price is shown on the <Link href="/pricing">pricing page</Link>{" "}
          before you pay.</li>
        <li>Membership is billed monthly in advance through Stripe, our payment processor, and
          renews automatically until you cancel.</li>
        <li>You can cancel at any time from your account page (&ldquo;Manage billing&rdquo;).
          Unless the law where you live says otherwise, payments already made are not refunded, and
          the membership ends when Stripe confirms the cancellation.</li>
        <li>We may change the price. A new price applies only from your next billing period, and we
          will tell you by email before it does.</li>
        <li>If a payment fails, we may pause the membership until it is settled.</li>
        <li>We may give an account with a linked Twitch or Kick channel the Streamer plan: the same
          access, free. It is our choice who gets it, it ends if you unlink your last channel, and
          we may end it at any time.</li>
        <li>Streamers may show pictures of their choice on the sides of their own screen. They are
          responsible for them: use only pictures you have the right to use, nothing illegal,
          hateful or misleading, and follow the rules of your streaming platform and the law on
          sponsored content. Sponsors you show are yours: we don&rsquo;t endorse them. We may remove
          a picture that breaks these terms.</li>
      </ul>

      <h2>4. Acceptable use</h2>
      <p>Please do not:</p>
      <ul>
        <li>scrape, crawl or bulk-download the site, or use it to build a competing data service;</li>
        <li>copy, resell or redistribute its data, charts or text, beyond sharing a link or a short
          quote with credit;</li>
        <li>try to get around the paywall, rate limits or security, or overload the site;</li>
        <li>use the site for anything unlawful.</li>
      </ul>
      <p>We may suspend or close an account that breaks these rules.</p>

      <h2>5. Data and content</h2>
      <p>
        Market data, filings and headlines come from third parties and stay theirs; we show them
        under their terms. The site&rsquo;s design, code, analytics and our own text belong to us.
        Data may be delayed, incomplete or wrong, and the site may be unavailable at times. We may
        change, add or remove features.
      </p>
      <p>
        The Lifestyle page links to other shops, some through affiliate programs, and stock pages
        and articles may show a card marked &ldquo;Sponsored&rdquo; for a research service: we may
        earn a commission when you buy through them, at no extra cost to you. A sponsored card is
        an advertisement, not a recommendation of that service or of any stock. Those purchases are between
        you and the shop, under its terms; we do not sell, ship or guarantee those products, and
        their prices and availability are set by the shop.
      </p>

      <h2>6. No warranty</h2>
      <p>
        The site is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of
        any kind, including accuracy, fitness for a particular purpose or uninterrupted service, to
        the extent the law allows.
      </p>

      <h2>7. Limit of liability</h2>
      <p>
        To the extent the law allows, we are not liable for any investment loss or for any indirect,
        incidental or consequential damage arising from your use of the site. Our total liability
        for any claim is limited to the amount you paid us in the 12 months before it. Nothing in
        these terms limits rights that consumer law in your country gives you and that cannot be
        waived.
      </p>

      <h2>8. Changes</h2>
      <p>
        We may update these terms. The date at the top shows the latest version. If a change matters
        for members, we will email them before it takes effect. Using the site after that means you
        accept the new terms.
      </p>

      {jurisdiction && (
        <>
          <h2>9. Governing law</h2>
          <p>These terms are governed by the laws of {jurisdiction}.</p>
        </>
      )}

      <h2>{jurisdiction ? "10" : "9"}. Contact</h2>
      <p>Questions about these terms: <Contact />.</p>
    </LegalPage>
  );
}
