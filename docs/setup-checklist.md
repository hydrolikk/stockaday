# Setup checklist

What is left to configure outside the code, as of 17 Dec 2026, from the public demo (M12) to
the launch basics (M15). No secrets or personal details belong in this file: the repo is public.

Legend: [ ] to do, [x] done, (Claude) = Claude can do it once you say so.

## 1. Tomorrow, first (after the nightly run has applied migrations 0011–0013)

- [ ] **Recreate the `web_app` role with SQL.** The console-made one belongs to `neon_superuser`
      (can read and write every table), and only Neon can remove that.
  1. Neon → Postgres database → Roles → ⋮ next to `web_app` → Delete.
  2. Generate a password with letters and digits only.
  3. Neon → SQL Editor, database `tickerday`:
     `CREATE ROLE web_app LOGIN PASSWORD '<password>';`
  4. Keep the password out of chats. It goes only into `ACCOUNTS_DATABASE_URL` (Vercel): the
     pooled `tickerday` connection string with `web_app` and this password.
- [ ] (Claude) Check the new role has no extra powers, that migrations 0011–0013 ran on
      production, and that `web_app` can touch only the account, blog and rate-limit tables.
      If the role was recreated after the migrations ran, Claude re-runs their grants.

## 2. Neon Auth (Better Auth settings page)

- [x] Auth enabled on `tickerday` (Auth URL = `NEON_AUTH_BASE_URL`).
- [x] Sign-up and sign-in with email on; verification by code, not required at sign-up.
- [x] Trusted domain `https://stockaday.app`.
- [ ] Application name: `Stockaday` (capital S).
- [x] Turn on "Revoke sessions on password reset" (seen on, 2026-12-22).
- [ ] Click "Acknowledge and dismiss" on the sign-up banner.
- [x] Give your own sign-in the Neon Auth role `admin` (Users list, or ask Claude). The admin
      dashboard's suspend, sign-out-everywhere and delete buttons run through Neon Auth as you,
      and Neon Auth refuses them otherwise (the dashboard says so; nothing is deleted).
- [ ] Try "Delete my account" once on the live site: register with a spare email address, delete that
      account from the bottom of `/account`, and check that logging in with it no longer works. Neon's
      documentation offers the call, but only a real account shows that the hosted service allows it.
      If it does not, the page says that the account could not be deleted, and nothing is lost.
- At launch: see section 7 (Resend SMTP, Allow Localhost off).

## 2b. Google sign-in

The code is in place and off. In this order:

- [ ] Before the release that needs a confirmed email for admin rights: on `/account`, confirm your
      own email with the emailed code. Until then `/admin` is closed to you.
- [ ] Turn on 2-step verification for the Google account with your admin email: it will open `/admin`.
- [ ] Google Cloud console → new project → Google Auth Platform: app name "Stock A Day", audience
      External, home page `https://stockaday.app`, privacy policy `https://stockaday.app/privacy`,
      terms `https://stockaday.app/terms`, authorised domain `stockaday.app`. Scopes: `openid`,
      `email` and `profile` only. While the app is in Testing, add each tester's Google address.
- [ ] Clients → Create client → Web application. Authorised redirect URI: the Auth URL from the Neon
      console (`NEON_AUTH_BASE_URL`) followed by `/callback/google`.
- [ ] Neon console → Settings → Auth → OAuth providers: remove Google (it uses Neon's shared keys,
      which the console cannot replace in place), then Add OAuth provider → Google, with your client
      ID and secret. Only there: not in the repo, not on Vercel, not in a chat.
- [ ] Vercel: `GOOGLE_SIGN_IN=1`, then redeploy.
- [ ] Try it with a test user: a new account; then an account whose email is not confirmed (it must be
      refused); then after confirming it (it must sign in to the same account).
- At launch: publish the app in the Google Auth Platform and ask for brand verification (the app's
  name and logo on Google's page). Google needs the home page and privacy policy open to all, so only
  after `PUBLIC_SITE=1`. It also wants proof that you own every domain used, and the redirect address
  is Neon's: it may refuse. Google's page then names Neon's address instead of ours.

## 3. Public demo (demo.stockaday.app)

- [x] Neon database `stockaday_demo` created.
- [ ] GitHub → Settings → Secrets and variables → Actions: secret `DEMO_DATABASE_URL`
      (the jobs connection string with database `stockaday_demo`) and variable
      `DEMO_SITE_URL` = `https://demo.stockaday.app`. (Check both are there.)
- [ ] Run the Demo workflow once: Actions → Demo → Run workflow. **It has never run yet**, so
      the demo database is still empty.
- [ ] Vercel: new project from the same repo, root directory `web`. Variables: `DEMO_MODE=1`,
      `WEB_DATABASE_URL` (read-only login on `stockaday_demo`), `REVALIDATE_SECRET` (same as
      the real site). No `SITE_PASSWORD` or `SESSION_SECRET`.
- [ ] Vercel → Settings → Domains: add `demo.stockaday.app` and the DNS record it shows.
- [ ] Optional: enable Analytics on the demo project.
- [ ] (Claude) Check the demo site once it is up.

## 4. Vercel, real site (stockaday.app)

- [ ] Analytics tab → Enable (if not done yet).
- [ ] Team Settings → Billing: check what happens when the Pro trial ends. Hobby is
      non-commercial; charging members needs Pro ($20/month).
- [ ] Environment variables (Production), then redeploy:
  - Accounts: `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET` (`openssl rand -base64 32`),
    `ACCOUNTS_DATABASE_URL`, `ADMIN_EMAILS` (your email).
  - Billing: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`,
    `PLAN_PRICE_LABEL` (e.g. `$9 a month`).
  - Legal pages: `LEGAL_NAME`, `CONTACT_EMAIL`, `LEGAL_JURISDICTION`. The contact mailbox is at Zoho
    Mail; its MX, SPF and DKIM records are in Vercel (Domains → stockaday.app → DNS Records). Keep them
    when adding Resend's (section 7).
  - Errors: `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN`; optional `SENTRY_ORG`, `SENTRY_PROJECT`,
    `SENTRY_AUTH_TOKEN`.
  - Optional: `RATE_LIMIT_AUTH` (default 10), `RATE_LIMIT_SEARCH` (default 60).
  - Leave `PUBLIC_SITE` empty until launch.

## 5. Stripe (only to take payments; start in test mode)

- [ ] Product "Stockaday membership" with one monthly price → `STRIPE_PRICE_ID`.
- [ ] Developers → Webhooks → endpoint `https://stockaday.app/api/stripe/webhook`, events
      `checkout.session.completed`, `customer.subscription.created`,
      `customer.subscription.updated`, `customer.subscription.deleted` → signing secret is
      `STRIPE_WEBHOOK_SECRET`.
- [ ] Settings → Billing → Customer portal: turn it on (cancel and update card).
- [ ] Secret key → `STRIPE_SECRET_KEY`.

## 6. Sentry

- [ ] Free account → new Next.js project → copy the DSN into both Sentry DSN variables.
- [ ] Project settings → Security & Privacy: turn on "Prevent storing of IP addresses".
- [ ] Optional: Settings → Auth Tokens for source maps (`SENTRY_AUTH_TOKEN`, org and project
      slugs).

## 6a. Twitch and Kick (players link their channel, SPEC §5.11)

Each platform's "Link" button on `/account` shows only once its two keys are in Vercel. The
Streamer plan (SPEC §5.6) needs a linked channel, so nobody can have it before this is done.
- [ ] Twitch: dev.twitch.tv/console (two-factor sign-in required) → Applications → Register.
      Name "Stock A Day", OAuth Redirect URL `https://stockaday.app/api/stream/twitch/callback`,
      category "Website Integration", client type "Confidential". Copy the Client ID into
      `TWITCH_CLIENT_ID`; "New Secret" → `TWITCH_CLIENT_SECRET`.
- [ ] Kick: kick.com → Settings → Developer → create an app. Redirect URL
      `https://stockaday.app/api/stream/kick/callback`, scopes `user:read` and `channel:read`.
      Copy the Client ID and Client Secret into `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET`.
- [ ] Redeploy, then link your own channel from `/account` to check.
- Note: migration 0022 gives `web_app` its rights on `stream_links` only if the role exists
  when it runs.

## 6b. Affiliate links (Lifestyle page, SPEC §5.10)

`/lifestyle` is open without the password, so the programs can review it. Links work as plain
links until the IDs below are set; then they earn.
- [ ] Fill the page first in `/admin/lifestyle` (a few books, clothing, flight links; you can add categories): Amazon
      reviews a site with real content.
- [ ] Amazon Associates (affiliate-program.amazon.com, or your country's store): sign up with
      `https://stockaday.app/lifestyle` as the site. Three qualifying sales within 180 days are
      needed to stay approved. Copy your tracking ID (e.g. `name-20`) into Vercel as
      `AMAZON_ASSOCIATE_TAG`. Use SiteStripe links if you ever add product images.
- [ ] Booking.com flights: apply through its affiliate partner network (Booking.com's own
      affiliate page says which: CJ, Awin or Travelpayouts). Commission is a flat amount per
      flight booked. Put the affiliate ID (`aid`) into Vercel as `BOOKING_AFFILIATE_ID`, or paste
      the network's tracking links straight into each destination (those are kept as they are).
      Destinations stay hidden until they have a link.
- [ ] Redeploy after setting the variables; `/admin/lifestyle` shows "set" next to each ID.
- Note: migrations 0014 and 0033 give `web_app` its rights on `lifestyle_items` and
  `lifestyle_categories` only if the role exists when they run. If `web_app` is recreated afterwards, Claude re-runs that grant (section 1).

## 6c. Sponsored cards (stock pages and articles, SPEC §5.13)

The cards stay hidden until a link is set. Until launch (`PUBLIC_SITE=1`) only `/lifestyle` is
open without the password, so a program's reviewer can't see the stock pages or the blog: apply
at launch, or apply with `https://stockaday.app/lifestyle` and describe the stock pages and
weekly articles where the card will go.
- [ ] Simply Wall St: apply at simplywall.st/affiliate-program (run through Impact; 55% of the
      first payment, per its page). Copy your tracking link into Vercel as
      `SIMPLY_WALL_ST_AFFILIATE_URL`. If Impact gives deep links, a link to a stock's page with
      `{ticker}` in place of the ticker works too.
- [ ] Seeking Alpha: apply at subscriptions.seekingalpha.com/affiliate_program (or
      affiliate@seekingalpha.com); it pays a fixed amount per new subscriber. Put the tracking
      link into Vercel as `SEEKING_ALPHA_AFFILIATE_URL`.
- [ ] Read each program's terms for how the card may describe it, and change the text in
      `web/lib/sponsors.ts` if they ask.
- [ ] Redeploy; `/admin/lifestyle` shows "set" next to each, and a signed-out visit to today's
      stock shows the card.

## 7. First test, then launch day

- [ ] Sign up first with the email in `ADMIN_EMAILS`, confirm it with the emailed code, open
      `/admin`. Then try a password reset and a second, normal account.
- [ ] Weekly blog: the first draft is written on Sunday (needs the `ANTHROPIC_API_KEY` GitHub
      secret); review and publish it in `/admin/articles`.
- At launch:
  - [x] Resend: verify stockaday.app (DNS records), then Neon → Email provider → Custom SMTP
        (host `smtp.resend.com`, port 465, user `resend`, password = Resend API key, sender
        e.g. `auth@stockaday.app`).
  - [x] Neon Auth: turn off "Allow Localhost".
  - [ ] Google Search Console: add the domain property `stockaday.app`, verify it with the DNS record it
        gives (in Vercel), then submit `https://stockaday.app/sitemap.xml`.
  - [ ] Bing Webmaster Tools: import the site from Google Search Console (Bing also feeds some AI
        assistants).
  - [ ] Have the terms and privacy policy reviewed.
  - [ ] Data licence: Yahoo and Finnhub free data are personal use only. A public site with real
        prices needs a display licence (Tiingo, about $250/month) and Vercel Pro.
  - [x] Set `PUBLIC_SITE=1` (removes the password, lets search engines index the site).

## 8. Code follow-ups (Claude)

- [x] Rename the site from "Ticker of the Day" to "Stock A Day", with the candle-sunrise logo
      (done 2026-12-17).
- [x] Admin rights only with a confirmed email (2026-12-22).
- [ ] Remaining SEO basics (offered earlier, not started).
