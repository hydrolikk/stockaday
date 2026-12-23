"""Price job. Usage:
python -m jobs.prices backfill [--tickers KO,BRK.B] [--limit N] [--batch-size 50]
python -m jobs.prices nightly  [--tickers ...] [--limit N]
"""

from __future__ import annotations

import argparse
import logging
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.prices import health
from jobs.prices.service import MAX_FULL_PER_NIGHT, RunConfig, run
from jobs.providers.yahoo import YahooPriceProvider


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.prices")
    p.add_argument("mode", choices=["backfill", "nightly"])
    p.add_argument("--tickers", type=lambda s: [t.strip() for t in s.split(",") if t.strip()])
    p.add_argument("--limit", type=int)
    p.add_argument("--batch-size", type=int, default=50)
    p.add_argument("--pause", type=float, nargs=2, default=(5.0, 10.0), metavar=("MIN", "MAX"))
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this UTC date")
    p.add_argument("--no-health", action="store_true", help="skip coverage checks (partial runs)")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    cfg = RunConfig(
        mode=args.mode,
        batch_size=args.batch_size,
        pause=tuple(args.pause),  # type: ignore[arg-type]
        tickers=args.tickers,
        limit=args.limit,
        max_full=MAX_FULL_PER_NIGHT if args.mode == "nightly" else None,
    )
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, f"prices_{args.mode}") as job:
        now = datetime.now(UTC) if args.date is None else None
        result = run(conn, YahooPriceProvider(), cfg, today, now=now)
        job.stats = result.stats()
        if result.failed or result.not_tried:
            job.status = "partial"
        h = None
        if not args.no_health and not args.tickers and args.limit is None:
            h = health.check(conn, now)
            job.stats["health"] = h.stats()

    print(f"Prices {args.mode} for {today}")
    print(f"  stocks requested     {result.requested:>6}")
    print(f"  updated (recent)     {result.incremental_ok:>6}")
    print(f"  full history         {len(result.full_ok):>6}")
    print(f"  deferred full        {result.deferred_full:>6}")
    print(f"  new splits           {result.new_splits or '-'}")
    print(
        f"  failed               {len(result.failed):>6}"
        + (f"  e.g. {dict(list(result.failed.items())[:5])}" if result.failed else "")
    )
    if result.not_tried:
        print(f"  not tried            {result.not_tried:>6}  (the provider stopped answering)")
    for session, n in sorted(result.rebuilt.items()):
        print(f"  rebuilt              {n:>6}  for {session}, from hourly prices")
    print(f"  rows written         {result.rows_written:>6}")
    print(f"  benchmark rows       {result.benchmark_rows:>6}")
    if h is not None:
        print(f"  coverage {h.covered}/{h.expected} = {h.coverage:.1%} on {h.latest_session}")
        print(f"  database size {h.db_bytes / 2**20:.0f} MB")
        for w in h.warnings:
            print(f"  WARNING: {w}")
        for f in h.failures:
            print(f"  FAILED: {f}")
        if not h.ok:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
