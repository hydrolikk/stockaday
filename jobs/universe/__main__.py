"""Universe job. Usage: python -m jobs.universe [--max-new N] [--file otherlisted.txt
--nasdaq-file nasdaqlisted.txt] [--sec-file x.json] [--no-sec] [--date YYYY-MM-DD] [--force]"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path

from jobs import config, db
from jobs.net import SecClient, public_client
from jobs.universe import directory, sec_tickers
from jobs.universe.sync import sync, write_report


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jobs.universe")
    p.add_argument(
        "--file", type=Path, help="read otherlisted.txt from disk instead of downloading"
    )
    p.add_argument("--nasdaq-file", type=Path, help="the same for nasdaqlisted.txt")
    p.add_argument(
        "--max-new", type=int, help="add at most this many stocks; the rest wait for the next run"
    )
    p.add_argument("--sec-file", type=Path, help="read company_tickers_exchange.json from disk")
    p.add_argument("--no-sec", action="store_true", help="skip CIK mapping (keeps existing CIKs)")
    p.add_argument("--date", type=date.fromisoformat, help="pretend today is this UTC date")
    p.add_argument("--force", action="store_true", help="allow an unusually large delisting count")
    p.add_argument(
        "--report", type=Path, default=config.REPORTS_DIR / "universe_classification.csv"
    )
    args = p.parse_args(argv)

    today = args.date or datetime.now(UTC).date()
    if bool(args.file) != bool(args.nasdaq_file):
        p.error("--file and --nasdaq-file go together: one alone would delist the other's stocks")
    if args.file:
        other_text, nasdaq_text = args.file.read_text(), args.nasdaq_file.read_text()
    else:
        with public_client() as client:
            other_text = directory.download(client)
            nasdaq_text = directory.download(client, directory.NASDAQLISTED_URL)
    other = directory.parse(other_text)
    nasdaq = directory.parse_nasdaq(nasdaq_text)
    rows = other.nyse() + nasdaq.rows

    cik_map: dict[str, int] | None = None
    if args.sec_file:
        cik_map = sec_tickers.parse_cik_map(json.loads(args.sec_file.read_text()))
    elif not args.no_sec:
        cik_map = sec_tickers.parse_cik_map(SecClient().get_json(sec_tickers.SEC_TICKERS_URL))

    with db.connect() as conn, db.job_run(conn, "universe") as run:
        result, classes = sync(conn, rows, today, cik_map, force=args.force, max_new=args.max_new)
        run.stats = result.stats()
        run.stats["file_created_at"] = str(other.created_at)
        run.stats["nasdaq_file_created_at"] = str(nasdaq.created_at)
    write_report(args.report, rows, classes, cik_map)

    print(f"Universe for {today} (files created {other.created_at} and {nasdaq.created_at})")
    print(f"  rows read            {len(other.rows) + len(nasdaq.rows):>6}")
    for exchange, n in result.rows.items():
        print(f"  {exchange + ' rows':<21}{n:>6}")
        print(f"  {exchange + ' kept (common)':<21}{result.kept[exchange]:>6}")
    for kind, n in result.excluded_by_kind.most_common():
        print(f"  excluded: {kind:<18}{n:>6}")
    if result.initial_load:
        print(f"  initial load: {len(result.listed)} securities created")
    else:
        print(
            f"  directory added/removed  {len(result.directory_added)}/"
            f"{len(result.directory_removed)}"
        )
        first = ", ".join(result.listed[:40]) + (" …" if len(result.listed) > 40 else "")
        print(f"  listed {len(result.listed)}: {first or '-'}")
        print(f"  delisted {result.delisted or '-'}")
        print(f"  renamed {result.renamed or '-'}  relisted {result.relisted or '-'}")
        print(f"  moved to the other exchange {result.moved or '-'}")
    if result.waiting:
        print(f"  waiting for the next runs {result.waiting}")
    if cik_map is not None:
        print(
            f"  CIK mapped           {result.cik_mapped:>6} / "
            f"{result.cik_mapped + len(result.unmapped)}"
        )
        if result.unmapped:
            print(
                f"  unmapped: {', '.join(result.unmapped[:40])}"
                + (" …" if len(result.unmapped) > 40 else "")
            )
    else:
        print("  CIK mapping skipped")
    print(f"  report: {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
