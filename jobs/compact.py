"""Weekly maintenance: roll daily bars older than 5 years + 30 days into weekly bars.

Usage: python -m jobs.compact
"""

from __future__ import annotations

import sys
from datetime import UTC, datetime

from jobs import db
from jobs.prices import store
from jobs.prices.service import latest_session


def main() -> int:
    with db.connect() as conn, db.job_run(conn, "compact") as job:
        latest = latest_session(conn) or datetime.now(UTC).date()
        cutoff = store.daily_cutoff(latest)
        with conn.transaction():
            moved = store.compact(conn, cutoff)
        job.stats = {"cutoff": str(cutoff), "daily_rows_moved": moved}
    print(f"Compacted daily bars before the week of {cutoff}: {moved} rows moved to weekly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
