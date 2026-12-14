"""Stock of the day. Usage: python -m jobs.pick [--guard] [--date YYYY-MM-DD]

Without --guard: makes sure today's row exists (fallback hash if missing), then writes a
random pick for tomorrow. With --guard (the pick-guard workflow): only today's row.
Dates are UTC dates.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.pick.service import Pick, run


def _line(label: str, p: Pick) -> str:
    state = "written" if p.written else "already stored"
    return f"  {label:<9} {p.pick_date}  {p.ticker:<8} {p.method:<14} ({state})"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m jobs.pick")
    parser.add_argument("--guard", action="store_true", help="only make sure today's row exists")
    parser.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    args = parser.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, "pick-guard" if args.guard else "pick") as job:
        result = run(conn, today, guard_only=args.guard)
        job.stats = result.stats()
    print("Stock of the day")
    print(_line("today", result.today))
    if result.tomorrow:
        print(_line("tomorrow", result.tomorrow))
    if result.eligible_tomorrow is not None:
        print(f"  eligible stocks for tomorrow: {result.eligible_tomorrow}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
