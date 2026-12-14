"""Key stats job. Usage: python -m jobs.stats"""

from __future__ import annotations

import sys

from jobs import db
from jobs.stats.service import run


def main() -> int:
    with db.connect() as conn, db.job_run(conn, "stats") as job:
        result = run(conn)
        job.stats = result.stats()
    print("Key stats")
    print(f"  active stocks        {result.stocks:>6}")
    print(f"  without prices       {result.without_prices:>6}")
    for status, n in result.by_status.most_common():
        print(f"  {status:<20} {n:>6}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
