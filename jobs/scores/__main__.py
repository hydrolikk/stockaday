"""Risk and outlook job (weekly). Usage: python -m jobs.scores [--no-fetch]"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime

from jobs import db
from jobs.providers.french import FrenchFactorProvider
from jobs.scores.service import run


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m jobs.scores")
    p.add_argument(
        "--no-fetch",
        action="store_true",
        help="use the stored Fama-French factors instead of downloading the latest",
    )
    args = p.parse_args(argv)
    provider = None if args.no_fetch else FrenchFactorProvider()
    with db.connect() as conn, db.job_run(conn, "scores") as job:
        result = run(conn, datetime.now(UTC).date(), provider)
        job.stats = result.stats()
    print("Risk and outlook")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  written              {result.written:>6}")
    for model, counts in result.status.items():
        parts = ", ".join(f"{k} {v}" for k, v in counts.most_common())
        print(f"  {model:<20} {parts}")
    print(f"  factor returns       {result.factors}; stored up to {result.factors_to or 'none'}")
    if result.factors.startswith("failed"):
        print("::warning::The Fama-French factors were not updated; the stored ones were used.")
    print(f"  took {result.seconds:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
