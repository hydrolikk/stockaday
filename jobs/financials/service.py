"""The financials job (SPEC §6.4): rebuild financial_statements for every company. No network.

Per CIK: its stored facts (fundamental_facts) and its 10-K/10-Q filings (report dates) go
through jobs.financials.statements; the company's rows are replaced as a whole. Facts are
streamed in CIK order so the whole table never sits in memory.
"""

from __future__ import annotations

import json
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

import psycopg

from jobs.financials.statements import Fact, Report, Statement, build

REPORT_FORMS = ("10-K", "10-Q")
CORE_ITEMS = ("revenue", "net_income", "total_assets", "total_liabilities", "equity")


@dataclass
class FinancialsResult:
    companies: int = 0
    with_statements: int = 0
    fiscal_years: int = 0
    ttm: int = 0
    seconds: float = 0.0
    item_coverage: Counter[str] = field(default_factory=Counter)  # companies with an FY0 value
    missing_core: dict[str, list[int]] = field(default_factory=lambda: defaultdict(list))

    def stats(self) -> dict[str, Any]:
        return {
            "companies": self.companies,
            "with_statements": self.with_statements,
            "fiscal_years": self.fiscal_years,
            "ttm": self.ttm,
            "item_coverage": dict(self.item_coverage),
            "missing_core": {k: v[:50] for k, v in self.missing_core.items()},
            "seconds": round(self.seconds, 1),
        }


def load_reports(conn: psycopg.Connection[Any]) -> dict[int, list[Report]]:
    out: dict[int, list[Report]] = defaultdict(list)
    for cik, form, report_date, accn, filed in conn.execute(
        "SELECT cik, form_type, report_date, accession_no, (accepted_at AT TIME ZONE 'UTC')::date"
        " FROM filings WHERE form_type = ANY(%s) AND NOT is_amendment AND report_date IS NOT NULL",
        (list(REPORT_FORMS),),
    ):
        out[cik].append(Report(form, report_date, accn, filed))
    return out


def _companies(conn: psycopg.Connection[Any]) -> list[int]:
    """CIKs of active stocks, foreign filers excluded (their statements are IFRS)."""
    return [
        r[0]
        for r in conn.execute(
            "SELECT DISTINCT cik FROM securities"
            " WHERE is_active AND cik IS NOT NULL AND NOT is_foreign_filer ORDER BY 1"
        )
    ]


def _rows(cik: int, statements: list[Statement]) -> list[tuple[Any, ...]]:
    return [
        (
            cik,
            st.kind,
            st.start,
            st.end,
            st.fiscal_year,
            st.filed,
            st.accession_no,
            json.dumps(st.values(), allow_nan=False),
            json.dumps(st.sources(), allow_nan=False),
        )
        for st in statements
    ]


def run(conn: psycopg.Connection[Any]) -> FinancialsResult:
    started = time.monotonic()
    result = FinancialsResult()
    ciks = _companies(conn)
    wanted = set(ciks)
    result.companies = len(ciks)
    reports = load_reports(conn)

    built: dict[int, list[Statement]] = {}
    current: int | None = None
    facts: list[Fact] = []

    def finish() -> None:
        if current is not None and current in wanted:
            built[current] = build(facts, reports.get(current, []))

    with conn.transaction(), conn.cursor(name="financial_facts") as cur:
        cur.itersize = 50_000
        cur.execute(
            "SELECT cik, concept, tag, period_start, period_end, value, form, filed, accession_no"
            " FROM fundamental_facts ORDER BY cik"
        )
        for cik, *row in cur:
            if cik != current:
                finish()
                current, facts = cik, []
            facts.append(Fact(*row))
        finish()

    rows: list[tuple[Any, ...]] = []
    for cik in ciks:
        statements = built.get(cik, [])
        fy = [s for s in statements if s.kind == "FY"]
        if fy:
            result.with_statements += 1
            result.fiscal_years += len(fy)
            for item in fy[0].items:
                result.item_coverage[item] += 1
            for item in CORE_ITEMS:
                if item not in fy[0].items:
                    result.missing_core[item].append(cik)
        result.ttm += sum(1 for s in statements if s.kind == "TTM")
        rows += _rows(cik, statements)

    with conn.transaction():
        conn.execute("DELETE FROM financial_statements")
        with conn.cursor().copy(
            "COPY financial_statements (cik, period_kind, period_start, period_end, fiscal_year,"
            " filed, accession_no, items, sources) FROM STDIN"
        ) as copy:
            for r in rows:
                copy.write_row(r)
    result.seconds = time.monotonic() - started
    return result
