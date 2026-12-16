"""Financials job (SPEC §6.4). Usage: python -m jobs.financials

Rebuilds financial_statements (fiscal years and trailing twelve months) from the stored SEC
facts. Prints, per statement item, the share of companies with a value for their latest
fiscal year: the coverage report of M9.
"""

from __future__ import annotations

import sys

from jobs import db
from jobs.financials.service import CORE_ITEMS, run


def main(argv: list[str] | None = None) -> int:
    del argv
    with db.connect() as conn, db.job_run(conn, "financials") as job:
        result = run(conn)
        job.stats = result.stats()
        tickers = {
            cik: t
            for cik, t in conn.execute(
                "SELECT DISTINCT ON (cik) cik, ticker FROM securities WHERE cik IS NOT NULL"
                " ORDER BY cik, is_active DESC, ticker"
            )
        }
    n = result.with_statements
    print("Financial statements")
    print(f"  companies (active, not foreign)  {result.companies:>6}")
    print(f"  with a fiscal year               {n:>6}")
    print(f"  fiscal years                     {result.fiscal_years:>6}")
    print(f"  TTM statements                   {result.ttm:>6}")
    print("  latest fiscal year, share of companies with each item:")
    for item, count in sorted(result.item_coverage.items(), key=lambda kv: -kv[1]):
        print(f"    {item:<24} {count:>6}  {count / n:>6.1%}" if n else f"    {item}")
    for item in CORE_ITEMS:
        missing = result.missing_core.get(item, [])
        if missing:
            names = ", ".join(tickers.get(c, str(c)) for c in missing[:30])
            print(f"  missing {item} ({len(missing)}): {names}")
    print(f"  took {result.seconds:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
