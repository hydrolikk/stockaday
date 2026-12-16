"""The financials job on recorded companies (SPEC §6.4): facts in, financial_statements out."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from typing import Any

import psycopg

from jobs.financials.service import run
from jobs.sec.parse import parse_companyfacts
from jobs.sec.service import replace_facts
from jobs.tests import fin_fixtures as fx

NOW = datetime(2026, 12, 16, 3, 0, tzinfo=UTC)
COMPANIES = ["el", "ko", "jpm", "mcd", "wmt"]


def seed(conn: psycopg.Connection[Any], foreign: tuple[str, ...] = ()) -> None:
    with conn.transaction():
        for sid, name in enumerate(COMPANIES, start=1):
            data = fx.raw(name)
            cik = data["cik"]
            conn.execute(
                "INSERT INTO securities (security_id, ticker, name, is_active, cik,"
                " is_foreign_filer, first_listed_seen) VALUES (%s, %s, %s, true, %s, %s, %s)",
                (sid, name.upper(), name, cik, name in foreign, date(2020, 1, 2)),
            )
            for form, report_date, accn, filed in data["reports"]:
                conn.execute(
                    "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
                    " report_date, title, url, session_date)"
                    " VALUES (%s, %s, %s, false, %s, %s, 't', 'u', %s)",
                    (accn, cik, form, datetime.fromisoformat(filed + "T21:00:00+00:00"),
                     report_date, filed),
                )  # fmt: skip
            replace_facts(conn, cik, parse_companyfacts(data["companyfacts"]), NOW)


def rows(conn: psycopg.Connection[Any], cik: int) -> list[tuple[Any, ...]]:
    return conn.execute(
        "SELECT period_kind, period_end, fiscal_year, filed, accession_no, items, sources"
        " FROM financial_statements WHERE cik = %s ORDER BY period_kind, period_end DESC",
        (cik,),
    ).fetchall()


def test_builds_statements_for_every_company(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    result = run(conn)
    assert (result.companies, result.with_statements) == (5, 5)
    assert result.fiscal_years == 4 + 4 + 1 + 4 + 3  # recorded 10-Ks: one for JPM, three for WMT
    assert result.ttm == 5
    assert result.item_coverage["revenue"] == 5 and not result.missing_core
    assert json.dumps(result.stats())

    el = rows(conn, fx.raw("el")["cik"])
    assert [(r[0], r[1]) for r in el] == [
        ("FY", date(2026, 6, 30)), ("FY", date(2025, 6, 30)), ("FY", date(2024, 6, 30)),
        ("FY", date(2023, 6, 30)), ("TTM", date(2026, 9, 30)),
    ]  # fmt: skip
    fy2025 = el[1]
    assert fy2025[2:5] == (2025, date(2025, 8, 20), "0001001250-25-000099")
    assert fy2025[5]["revenue"] == 14326e6 and fy2025[5]["equity"] == 3865e6
    assert (
        fy2025[6]["revenue"]["tag"] == "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax"
    )
    assert fy2025[6]["revenue"]["accession_no"] == "0001001250-26-000041"  # restated in FY2026


def test_reruns_replace_rows_and_skip_foreign_filers(conn: psycopg.Connection[Any]) -> None:
    seed(conn, foreign=("wmt",))
    run(conn)
    first = conn.execute("SELECT count(*) FROM financial_statements").fetchone()
    result = run(conn)
    assert conn.execute("SELECT count(*) FROM financial_statements").fetchone() == first
    assert result.companies == 4
    assert rows(conn, fx.raw("wmt")["cik"]) == []


def test_web_role_can_read_statements(conn: psycopg.Connection[Any]) -> None:
    if not conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'web_ro'").fetchone():
        return
    privs = conn.execute(
        "SELECT has_table_privilege('web_ro', 'financial_statements', 'SELECT'),"
        "       has_table_privilege('web_ro', 'financial_statements', 'INSERT')"
    ).fetchone()
    assert privs == (True, False)
