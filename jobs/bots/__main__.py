"""Robot players vote on today's pick (SPEC §5.11).

Usage: python -m jobs.bots [--date YYYY-MM-DD]
       python -m jobs.bots --train [--date YYYY-MM-DD]

Creates the robots on its first run. Runs just after midnight UTC, after the pick guard, so the
robots' votes are there from the start of the pick day. `--train` refits the model robots on the
price history and prints each model's walk-forward backtest (weekly, Sundays).
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.bots.service import run
from jobs.bots.train import train


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.bots")
    parser.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    parser.add_argument("--train", action="store_true", help="refit the model robots")
    args = parser.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    if args.train:
        with db.connect() as conn, db.job_run(conn, "bots-train") as job:
            trained = train(conn, today)
            job.stats = trained.stats()
        for name, bt in trained.models.items():
            acc, base = bt["accuracy"], bt["always_up"]
            if acc is None:
                print(f"{name:14} no backtest (too little history)")
                continue
            print(
                f"{name:14} right {acc:.1%} vs always up {base:.1%}"
                f" ({acc - base:+.1%}), calls up {bt['up_share']:.0%}, {bt['n']} calls"
            )
        return 0
    with db.connect() as conn, db.job_run(conn, "bots") as job:
        result = run(conn, today)
        job.stats = result.stats()
        if result.model_error:
            job.status = "partial"
    if result.created:
        print(f"Robots: created {result.created}")
    if result.renamed:
        print(f"Robots: names already taken, numbered instead: {', '.join(result.renamed)}")
    if result.trained:
        print("Robots: trained the models first (no weekly training yet)")
    if not result.pick:
        print(f"Robots: no pick for {today} yet, no votes")
    else:
        print(f"Robots: {result.voted} voted on {today}'s pick ({result.votes} new votes)")
    if result.model_error:
        print(f"Robots: the model robots did not vote: {result.model_error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
