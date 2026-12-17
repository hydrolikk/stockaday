"""Key stats job. Usage: python -m jobs.stats [--no-fetch]

Also asks Yahoo for market cap and EPS of stocks whose SEC data can't give them (SPEC §6.2);
--no-fetch uses only what is already stored.
"""

from __future__ import annotations

import argparse
import sys

from jobs import db
from jobs.stats.service import run


def main() -> int:
    ap = argparse.ArgumentParser(prog="python -m jobs.stats")
    ap.add_argument("--no-fetch", action="store_true", help="don't ask Yahoo")
    args = ap.parse_args()
    provider = None
    if not args.no_fetch:
        from jobs.providers.yahoo import YahooFundamentalsProvider

        provider = YahooFundamentalsProvider()
    with db.connect() as conn, db.job_run(conn, "stats") as job:
        result = run(conn, provider)
        job.stats = result.stats()
    print("Key stats")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  without prices       {result.without_prices:>6}")
    print(f"  from Yahoo           {result.from_provider:>6}")
    print(f"  Yahoo fetches        {result.fetched:>6}  ({result.fetch_errors} errors)")
    for status, n in result.by_status.most_common():
        print(f"  {status:<20} {n:>6}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
