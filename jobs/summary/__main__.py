"""Company summary (SPEC §6.5). Usage:
    python -m jobs.summary                     # today's and tomorrow's picks, if not yet written
    python -m jobs.summary --tickers KO,JPM    # these stocks, written again even if recent
    python -m jobs.summary --tickers KO --dry-run   # print the prompt; no API call, nothing stored

Needs ANTHROPIC_API_KEY; without it (local runs) the job does nothing. Each summary is one
Claude request, a few cents.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from datetime import UTC, date, datetime

from jobs import db
from jobs.net import SecClient
from jobs.summary import inputs
from jobs.summary.service import (
    SYSTEM,
    ClaudeWriter,
    business_text,
    pick_targets,
    run,
    ticker_targets,
)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.summary")
    p.add_argument("--tickers", type=lambda s: [t.strip() for t in s.split(",") if t.strip()])
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this UTC date")
    p.add_argument("--dry-run", action="store_true", help="print the prompt and stop")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    today = args.date or datetime.now(UTC).date()

    if not args.dry_run and not os.environ.get("ANTHROPIC_API_KEY", "").strip():
        print("ANTHROPIC_API_KEY is not set: no summaries written (local run).")
        return 0

    sec = SecClient()
    with db.connect() as conn:
        targets = ticker_targets(conn, args.tickers) if args.tickers else pick_targets(conn, today)
        if args.dry_run:
            for sid in targets:
                x = inputs.load(conn, sid)
                if x is None:
                    continue
                x.business_text = business_text(sec, x)
                print(f"===== system =====\n{SYSTEM}\n===== {x.ticker} =====")
                print(inputs.render(x, today))
            return 0
        with db.job_run(conn, "summary") as job:
            result = run(conn, ClaudeWriter(), sec, today, targets, force=bool(args.tickers))
            job.stats = result.stats()
            if result.failed:
                job.status = "partial"

    print(f"Company summaries for {today}")
    print(f"  written  {', '.join(result.written) or '-'}")
    print(f"  reused   {', '.join(result.reused) or '-'}  (written in the last few days)")
    if result.no_business_section:
        print(f"  without the annual report's business section: {result.no_business_section}")
    print(f"  tokens   {result.input_tokens} in, {result.output_tokens} out")
    if result.failed:
        print(f"  failed   {result.failed}")
    return 1 if result.failed and not result.written else 0


if __name__ == "__main__":
    sys.exit(main())
