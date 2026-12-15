"""News job. Usage:
python -m jobs.news [--tickers KO,BRK.B] [--limit N] [--max-minutes M] [--no-backfill]
                    [--date YYYY-MM-DD]
"""

from __future__ import annotations

import argparse
import logging
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

from jobs import db
from jobs.net import peak_rate
from jobs.news.service import NewsConfig, run
from jobs.providers.finnhub import MAX_PER_MINUTE, FinnhubNewsProvider


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.news")
    p.add_argument("--tickers", type=lambda s: [t.strip() for t in s.split(",") if t.strip()])
    p.add_argument("--limit", type=int)
    p.add_argument("--max-minutes", type=float, default=120.0)
    p.add_argument("--no-backfill", action="store_true")
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this date")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    # Finnhub's from/to dates are calendar dates; New York's is the one that matters here.
    today = args.date or datetime.now(ZoneInfo("America/New_York")).date()
    provider = FinnhubNewsProvider()
    cfg = NewsConfig(
        tickers=args.tickers,
        limit=args.limit,
        max_minutes=args.max_minutes,
        backfill=not args.no_backfill,
    )
    with db.connect() as conn, db.job_run(conn, "news") as job:
        result = run(conn, provider, cfg, today)
        peak = peak_rate(provider.request_times, window=60.0)
        job.stats = result.stats() | {
            "requests": len(provider.request_times),
            "peak_per_minute": peak,
        }
        if result.failed or result.nightly_skipped:
            job.status = "partial"

    print(f"News for {today}")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  nightly updated      {result.nightly_ok:>6}")
    print(f"  nightly out of time  {result.nightly_skipped:>6}")
    print(
        f"  failed               {len(result.failed):>6}"
        + (f"  e.g. {dict(list(result.failed.items())[:3])}" if result.failed else "")
    )
    print(
        f"  backfill             {result.backfill_stocks:>6} stocks,"
        f" {result.backfill_requests} requests, {result.backfill_completed} reached one year;"
        f" {result.backfill_remaining} still to go"
    )
    print(
        f"  articles             {result.articles_received:>6} received, {result.articles_new} new,"
        f" {result.duplicates} duplicates, {result.over_cap} over the 5-a-day cap"
    )
    print(
        f"  full responses       {result.cut_short:>6}  (older part fetched again)"
        + (
            f"; {len(result.days_cut)} days too busy to reach their oldest, e.g."
            f" {', '.join(result.days_cut[:3])}"
            if result.days_cut
            else ""
        )
    )
    print(f"  re-placed            {result.replaced:>6}")
    print(
        f"  requests {len(provider.request_times)} in {result.seconds:.1f} s;"
        f" peak {peak} per minute (limit {MAX_PER_MINUTE})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
