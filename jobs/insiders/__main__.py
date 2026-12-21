"""Insider-trades job (SPEC §6.8). Usage: python -m jobs.insiders [--limit N] [--max-minutes M]

Reads the Form 4s that jobs.sec listed, newest first, through the shared SEC client.
"""

from __future__ import annotations

import argparse
import logging
import sys
import time

from jobs import db
from jobs.insiders.service import run
from jobs.net import SEC_MAX_PER_SECOND, SecClient, peak_rate


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.insiders")
    p.add_argument("--limit", type=int, help="read at most this many filings")
    p.add_argument("--max-minutes", type=float, help="stop starting new filings after this")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    client = SecClient()
    started = time.monotonic()
    with db.connect() as conn, db.job_run(conn, "insiders") as job:
        result = run(conn, client, limit=args.limit, max_minutes=args.max_minutes)
        elapsed = time.monotonic() - started
        peak = peak_rate(client.request_times)
        job.stats = result.stats() | {"seconds": round(elapsed, 1), "peak_per_second": peak}
        if result.failed:
            job.status = "partial"
    print("Insider trades (Form 4)")
    print(f"  pending at start     {result.pending:>6}")
    print(f"  read                 {result.read:>6}  ({result.other_issuer} about another issuer)")
    print(f"  purchases and sales  {result.trades:>6}")
    print(f"  failed               {len(result.failed):>6}")
    print(f"  deleted (too old)    {result.deleted:>6}")
    print(f"  still pending        {result.left:>6}")
    print(f"  {elapsed:.1f} s; peak {peak} requests per second (limit {SEC_MAX_PER_SECOND:g})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
