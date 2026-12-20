"""Robot players vote on today's pick (SPEC §5.11).

Usage: python -m jobs.bots [--date YYYY-MM-DD]

Creates the robots on its first run. Runs just after midnight UTC, after the pick guard, so the
robots' votes are there from the start of the pick day.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.bots.service import run


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.bots")
    parser.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    args = parser.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, "bots") as job:
        result = run(conn, today)
        job.stats = result.stats()
    if result.created:
        print(f"Robots: created {result.created}")
    if result.renamed:
        print(f"Robots: names already taken, numbered instead: {', '.join(result.renamed)}")
    if not result.pick:
        print(f"Robots: no pick for {today} yet, no votes")
    else:
        print(f"Robots: {result.voted} voted on {today}'s pick ({result.votes} new votes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
