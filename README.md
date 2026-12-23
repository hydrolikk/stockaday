# Stock A Day

A private data-analytics portfolio site: one NYSE or Nasdaq stock featured per day, with an annotated
price chart, key stats and analytics. See `SPEC.md` for the plan and `CLAUDE.md` for commands.

Status: milestone 8 (deployment, schedules and failure alerts). The code is in the repo; the one-time setup of Neon, Vercel and GitHub Secrets is in [docs/DEPLOY.md](docs/DEPLOY.md).

The news job needs a free Finnhub API key in `FINNHUB_API_KEY` (in `.env`; see `.env.example`).
