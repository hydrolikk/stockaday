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
- [ ] Turn on "Revoke sessions on password reset".
- [ ] Click "Acknowledge and dismiss" on the sign-up banner.
- At launch: see section 7 (Resend SMTP, Allow Localhost off).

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
  - Legal pages: `LEGAL_NAME`, `CONTACT_EMAIL`, `LEGAL_JURISDICTION`.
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

## 7. First test, then launch day

- [ ] Sign up first with the email in `ADMIN_EMAILS`, confirm it with the emailed code, open
      `/admin`. Then try a password reset and a second, normal account.
- [ ] Weekly blog: the first draft is written on Sunday (needs the `ANTHROPIC_API_KEY` GitHub
      secret); review and publish it in `/admin/articles`.
- At launch:
  - [ ] Resend: verify stockaday.app (DNS records), then Neon → Email provider → Custom SMTP
        (host `smtp.resend.com`, port 465, user `resend`, password = Resend API key, sender
        e.g. `auth@stockaday.app`).
  - [ ] Neon Auth: turn off "Allow Localhost".
  - [ ] Have the terms and privacy policy reviewed.
  - [ ] Data licence: Yahoo and Finnhub free data are personal use only. A public site with real
        prices needs a display licence (Tiingo, about $250/month) and Vercel Pro.
  - [ ] Set `PUBLIC_SITE=1` (removes the password, lets search engines index the site).

## 8. Code follow-ups (Claude)

- [x] Rename the site from "Ticker of the Day" to "Stock A Day", with the candle-sunrise logo
      (done 2026-12-17).
- [ ] Admin rights only with a confirmed email (today any account whose email is in
      `ADMIN_EMAILS` is admin, confirmed or not).
- [ ] Remaining SEO basics (offered earlier, not started).
