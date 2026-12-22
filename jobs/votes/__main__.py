"""Scores the votes on past picks and awards their XP (SPEC §5.11).

Usage: python -m jobs.votes [--date YYYY-MM-DD] [--rebuild-xp]
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, date, datetime
from typing import Any

import psycopg

from jobs import db
from jobs.votes import xp
from jobs.votes.service import VotesResult, run


def score(
    conn: psycopg.Connection[Any], today: date, rebuild_xp: bool = False
) -> tuple[VotesResult, xp.XpResult]:
    """Scores and XP in one transaction: a player never sees a scored call without its XP."""
    with conn.transaction():
        return run(conn, today), xp.run(conn, today, rebuild=rebuild_xp)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.votes")
    parser.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    parser.add_argument(
        "--rebuild-xp", action="store_true", help="delete every XP award and recompute them all"
    )
    args = parser.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, "votes") as job:
        result, awards = score(conn, today, args.rebuild_xp)
        job.stats = {**result.stats(), "xp": awards.stats()}
    scored = ", ".join(f"{k} {v}" for k, v in sorted(result.scored.items())) or "none"
    print(f"Votes: picks scored: {scored}; waiting for prices: {result.pending}")
    given = ", ".join(f"{k} {v}" for k, v in sorted(awards.awarded.items())) or "none"
    print(f"XP: new awards: {given}; players: {awards.players}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
