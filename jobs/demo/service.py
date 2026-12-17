"""Writes the demo data set to the demo database, then runs the real stats and analytics on it.

Guarded twice: the URL must not be DATABASE_URL, and the database must hold only demo
securities (every CIK at or above CIK_BASE). A database with any real stock is refused.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from jobs import db
from jobs.analytics import service as analytics
from jobs.demo.companies import CIK_BASE, COMPANIES
from jobs.demo.generate import DemoData, build
from jobs.stats import service as stats

# Tables the demo rebuilds in full each night (securities are upserted, never deleted).
REBUILT = [
    "stock_summaries",
    "stock_of_the_day",
    "financial_statements",
    "fundamental_facts",
    "filings",
    "corporate_actions",
    "daily_prices",
    "benchmark_prices",
    "sec_companies",
]


class NotADemoDatabase(RuntimeError):
    pass


def check_demo(conn: psycopg.Connection[Any]) -> None:
    row = conn.execute(
        "SELECT count(*) FROM securities WHERE cik IS NULL OR cik < %s", (CIK_BASE,)
    ).fetchone()
    assert row is not None
    if row[0]:
        raise NotADemoDatabase(
            f"this database holds {row[0]} real securities: the demo writes only to its own"
            " database (DEMO_DATABASE_URL)"
        )


@dataclass
class DemoResult:
    through: date
    stocks: int
    sessions: int
    filings: int
    pick: str

    def stats(self) -> dict[str, Any]:
        return {
            "through": self.through.isoformat(),
            "stocks": self.stocks,
            "sessions": self.sessions,
            "filings": self.filings,
            "pick": self.pick,
        }


def write(conn: psycopg.Connection[Any], data: DemoData) -> None:
    check_demo(conn)
    with conn.transaction():
        for table in REBUILT:
            conn.execute(f"DELETE FROM {table}")
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO securities (security_id, ticker, name, cik, sic_code, sector,"
                " first_listed_seen) VALUES (%s, %s, %s, %s, %s, sic_sector(%s::smallint), %s)"
                " ON CONFLICT (security_id) DO UPDATE SET ticker = excluded.ticker,"
                " name = excluded.name, cik = excluded.cik, sic_code = excluded.sic_code,"
                " sector = excluded.sector, updated_at = now()",
                [(*s[:5], s[4], s[5]) for s in data.securities],
            )
            cur.execute(
                "SELECT setval('securities_security_id_seq',"
                " (SELECT max(security_id) FROM securities))"
            )
            cur.executemany(
                "INSERT INTO sec_companies (cik, name, entity_type, sic_code, sic_description,"
                " latest_annual_form, sec_tickers, needs_facts) VALUES (%s, %s, %s, %s, %s, %s,"
                " %s, false)",
                data.sec_companies,
            )
            _copy(
                cur,
                "daily_prices",
                "security_id, session_date, open, high, low, close, volume",
                data.daily_prices,
            )
            _copy(cur, "benchmark_prices", "symbol, session_date, close", data.benchmark_prices)
            _copy(
                cur,
                "corporate_actions",
                "security_id, ex_date, action, value",
                data.corporate_actions,
            )
            cur.executemany(
                "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
                " report_date, items, is_earnings, title, url, session_date)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                data.filings,
            )
            cur.executemany(
                "INSERT INTO fundamental_facts (cik, concept, period_start, period_end, value,"
                " unit, form, fiscal_period, filed, accession_no, tag)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                data.fundamental_facts,
            )
            cur.executemany(
                "INSERT INTO financial_statements (cik, period_kind, period_start, period_end,"
                " fiscal_year, filed, accession_no, items, sources)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                [(*r[:7], Jsonb(r[7]), Jsonb(r[8])) for r in data.financial_statements],
            )
            cur.executemany(
                "INSERT INTO stock_summaries (security_id, written_on, as_of_session, business,"
                " recent, model, inputs, input_tokens, output_tokens)"
                " VALUES (%s, %s, %s, %s, %s, %s, '{}', 0, 0)",
                data.summaries,
            )
            cur.executemany(
                "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES (%s, %s, %s)",
                data.picks,
            )


def _copy(cur: psycopg.Cursor[Any], table: str, columns: str, rows: list[tuple[Any, ...]]) -> None:
    with cur.copy(f"COPY {table} ({columns}) FROM STDIN") as cp:
        for r in rows:
            cp.write_row(r)


def run(conn: psycopg.Connection[Any], through: date, today: date) -> DemoResult:
    """Rebuild the demo data through `through`, then key stats and analytics like the nightly."""
    data = build(through, today)
    write(conn, data)
    with db.job_run(conn, "stats") as job:
        job.stats = stats.run(conn, None).stats()
    with db.job_run(conn, "analytics") as job:
        job.stats = analytics.run(conn, today).stats()
    pick = next(p for p in data.picks if p[0] == today)
    return DemoResult(
        through,
        len(COMPANIES),
        len(data.benchmark_prices),
        len(data.filings),
        COMPANIES[pick[1] - 1].ticker,
    )
