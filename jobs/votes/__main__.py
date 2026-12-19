"""Scores the votes on past picks (SPEC §5.11). Usage: python -m jobs.votes [--date YYYY-MM-DD]"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.votes.service import run


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.votes")
    parser.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    args = parser.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, "votes") as job:
        result = run(conn, today)
        job.stats = result.stats()
    scored = ", ".join(f"{k} {v}" for k, v in sorted(result.scored.items())) or "none"
    print(f"Votes: picks scored: {scored}; waiting for prices: {result.pending}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
