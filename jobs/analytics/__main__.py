"""Analytics job. Usage: python -m jobs.analytics [--today YYYY-MM-DD]

--today is the New York date of the run (default: now); it only decides whether the new year
has had a session yet (the year-to-date card).
"""

from __future__ import annotations

import argparse
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

from jobs import db
from jobs.analytics.service import run


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.analytics")
    parser.add_argument("--today", type=date.fromisoformat)
    args = parser.parse_args(argv)
    today = args.today or datetime.now(ZoneInfo("America/New_York")).date()
    with db.connect() as conn, db.job_run(conn, "analytics") as job:
        result = run(conn, today)
        job.stats = result.stats()
    print("Analytics")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  written              {result.written:>6}")
    print(f"  without prices       {result.without_prices:>6}")
    print(f"  sector indices       {result.sectors:>6}")
    if result.thin_sessions:
        print(f"  left out             {', '.join(result.thin_sessions)} (prices still missing)")
    for card, counts in result.status.items():
        parts = ", ".join(f"{k} {v}" for k, v in counts.most_common())
        print(f"  {card:<20} {parts}")
    print(f"  bad-data exclusions  {len(result.exclusions):>6}")
    for ticker, d, r in result.exclusions[:10]:
        print(f"    {ticker:<8} {d}  {r:+.1%}")
    print(f"  took {result.seconds:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
