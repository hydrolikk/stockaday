"""Usage: python -m jobs.demo [--through YYYY-MM-DD] [--today YYYY-MM-DD]

Rebuilds the public demo's database (DEMO_DATABASE_URL) with simulated data through the latest
closed session, then runs key stats and analytics on it (SPEC §5.5). Never touches DATABASE_URL.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, date, datetime

from jobs import config, db
from jobs.demo import service
from jobs.demo.generate import latest_session


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m jobs.demo")
    ap.add_argument("--through", type=date.fromisoformat, help="last session (default: latest)")
    ap.add_argument("--today", type=date.fromisoformat, help="UTC date of today's pick")
    args = ap.parse_args(argv)
    url = config.require("DEMO_DATABASE_URL")
    if url == os.environ.get("DATABASE_URL", "").strip():
        print("DEMO_DATABASE_URL is the real database (DATABASE_URL): refusing.", file=sys.stderr)
        return 2
    now = datetime.now(UTC)
    through = args.through or latest_session(now)
    today = args.today or now.date()
    with db.connect(url) as conn:
        try:
            service.check_demo(conn)
        except service.NotADemoDatabase as exc:
            print(f"refusing: {exc}", file=sys.stderr)
            return 2
        with db.job_run(conn, "demo") as job:
            result = service.run(conn, through, today)
            job.stats = result.stats()
    print(
        f"Demo through {result.through}: {result.stocks} stocks, {result.sessions} sessions,"
        f" {result.filings} filings; today's pick {result.pick}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
