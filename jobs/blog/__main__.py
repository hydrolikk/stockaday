"""Weekly blog draft (SPEC §5.7). Usage:
    python -m jobs.blog                        # this week's draft, unless one exists
    python -m jobs.blog --force                # write this week's draft again (if not published)
    python -m jobs.blog --date 2026-12-12      # the week ending on or before this date
    python -m jobs.blog --dry-run              # print the prompt; no API call, nothing stored

Needs ANTHROPIC_API_KEY; without it (local runs) the job does nothing. One Claude request a
week. The draft is published by hand from /admin/articles.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.blog import facts
from jobs.blog.service import RESEARCH_SYSTEM, SYSTEM, run
from jobs.summary.service import ClaudeJson, ClaudeResearch


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.blog")
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this UTC date")
    p.add_argument("--force", action="store_true", help="write this week's draft again")
    p.add_argument("--dry-run", action="store_true", help="print the prompt and stop")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    today = args.date or datetime.now(UTC).date()

    if not args.dry_run and not os.environ.get("ANTHROPIC_API_KEY", "").strip():
        print("ANTHROPIC_API_KEY is not set: no weekly article written (local run).")
        return 0

    with db.connect() as conn:
        if args.dry_run:
            week = facts.load(conn, today)
            if week is None:
                print("No prices yet.")
                return 0
            print(f"===== research system =====\n{RESEARCH_SYSTEM}")
            print(f"===== writer system =====\n{SYSTEM}\n===== facts =====\n{facts.render(week)}")
            return 0
        with db.job_run(conn, "blog") as job:
            result = run(conn, ClaudeJson(), today, force=args.force, researcher=ClaudeResearch())
            job.stats = result.stats()
            if result.status == "failed":
                job.status = "failed"

    print(f"Weekly article ({today}): {result.status} {result.slug or ''} {result.detail}".rstrip())
    print(f"  tokens {result.input_tokens} in, {result.output_tokens} out")
    return 1 if result.status == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
