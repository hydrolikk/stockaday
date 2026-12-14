"""Weekly maintenance: roll daily bars older than 5 years + 30 days into weekly bars, and
drop filings older than 10 years and news older than 3 years (SPEC §4).

Usage: python -m jobs.compact
"""

from __future__ import annotations

import sys
from datetime import UTC, datetime

from jobs import db
from jobs.news.service import RETENTION_YEARS, prune
from jobs.prices import store
from jobs.prices.service import latest_session
from jobs.sec.service import FILINGS_YEARS, years_before


def main() -> int:
    with db.connect() as conn, db.job_run(conn, "compact") as job:
        latest = latest_session(conn) or datetime.now(UTC).date()
        cutoff = store.daily_cutoff(latest)
        with conn.transaction():
            moved = store.compact(conn, cutoff)
            filings_cutoff = years_before(datetime.now(UTC).date(), FILINGS_YEARS)
            pruned = conn.execute(
                "DELETE FROM filings WHERE accepted_at < %s", (filings_cutoff,)
            ).rowcount
            news_pruned = prune(conn, datetime.now(UTC).date())
        job.stats = {
            "cutoff": str(cutoff),
            "daily_rows_moved": moved,
            "filings_pruned": pruned,
            "news_pruned": news_pruned,
        }
    print(f"Compacted daily bars before the week of {cutoff}: {moved} rows moved to weekly.")
    print(f"Pruned {pruned} filings accepted before {filings_cutoff}.")
    print(f"Pruned {news_pruned} news articles older than {RETENTION_YEARS} years.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
