"""Risk and outlook job (weekly). Usage: python -m jobs.scores"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime

from jobs import db
from jobs.scores.service import run


def main(argv: list[str] | None = None) -> int:
    argparse.ArgumentParser(prog="python -m jobs.scores").parse_args(argv)
    with db.connect() as conn, db.job_run(conn, "scores") as job:
        result = run(conn, datetime.now(UTC).date())
        job.stats = result.stats()
    print("Risk and outlook")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  written              {result.written:>6}")
    for model, counts in result.status.items():
        parts = ", ".join(f"{k} {v}" for k, v in counts.most_common())
        print(f"  {model:<20} {parts}")
    print(f"  took {result.seconds:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
