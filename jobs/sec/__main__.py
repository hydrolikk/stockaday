"""SEC job. Usage: python -m jobs.sec [--tickers KO,BRK.B] [--limit N] [--date YYYY-MM-DD]
                                [--refetch-facts]

--refetch-facts marks every company as needing companyfacts, so this run (and, if it stops
early, the next ones) downloads them all again: the one-time backfill when the stored concepts
change (M9). Combine with --tickers to refetch only those companies.
"""

from __future__ import annotations

import argparse
import logging
import sys
import time
from datetime import UTC, date, datetime

from jobs import db
from jobs.net import SEC_MAX_PER_SECOND, SecClient, peak_rate
from jobs.sec.service import SecConfig, mark_all_for_facts, run


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.sec")
    p.add_argument("--tickers", type=lambda s: [t.strip() for t in s.split(",") if t.strip()])
    p.add_argument("--limit", type=int)
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this UTC date")
    p.add_argument("--refetch-facts", action="store_true", help="download every companyfacts")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # one line per request is too much

    today = args.date or datetime.now(UTC).date()
    client = SecClient()
    started = time.monotonic()
    with db.connect() as conn, db.job_run(conn, "sec") as job:
        if args.refetch_facts:
            marked = mark_all_for_facts(conn, args.tickers)
            print(f"marked {marked} companies to refetch companyfacts")
        result = run(conn, client, SecConfig(tickers=args.tickers, limit=args.limit), today)
        elapsed = time.monotonic() - started
        peak = peak_rate(client.request_times)
        job.stats = result.stats() | {
            "requests": len(client.request_times),
            "seconds": round(elapsed, 1),
            "peak_per_second": peak,
        }
        if result.failed:
            job.status = "partial"

    print(f"SEC for {today}")
    print(f"  companies requested  {result.requested:>6}")
    print(f"  updated              {result.updated:>6}")
    print(
        f"  new filings          {result.new_filings:>6}  (earnings releases {result.new_earnings})"
    )
    print(f"  new Form 4s listed   {result.new_form4:>6}  (read by jobs.insiders)")
    print(f"  older history pages  {result.older_pages:>6}")
    print(f"  companyfacts fetched {result.facts_fetched:>6}  ({result.facts_rows} facts)")
    print(
        f"  failed               {len(result.failed):>6}"
        + (f"  e.g. {dict(list(result.failed.items())[:3])}" if result.failed else "")
    )
    print(f"  foreign filers       {result.foreign_filers:>6}  (active stocks)")
    print(
        f"  SIC 6770 (SPAC)      {len(result.spacs_by_sic):>6}  "
        + ", ".join(result.spacs_by_sic[:20])
    )
    print(
        f"  N-CSR filers (funds) {len(result.funds_by_ncsr):>6}  "
        + ", ".join(result.funds_by_ncsr[:20])
    )
    if result.spacs_by_sic or result.funds_by_ncsr:
        print("    (excluded from the universe at the next `jobs.universe` run)")
    print(
        f"  requests {len(client.request_times)} in {elapsed:.1f} s;"
        f" peak {peak} per second (limit {SEC_MAX_PER_SECOND:g})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
