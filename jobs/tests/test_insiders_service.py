"""The insider-trades job end to end (SPEC §6.8), on the fake SEC."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg

from jobs.insiders.service import form4_url, run
from jobs.tests.conftest import FIXTURES
from jobs.tests.fake_sec import FakeSec

NOW = datetime(2026, 12, 14, 23, 30, tzinfo=UTC)
KO = 21344
KO_XML = (FIXTURES / "form4" / "ko_exercise_and_sale.xml").read_text()
OTHER_XML = (FIXTURES / "form4" / "synthetic_purchase_two_owners.xml").read_text()


def listed(conn: psycopg.Connection[Any], rows: list[tuple[str, int, datetime]]) -> None:
    with conn.transaction():
        for acc, cik, when in rows:
            conn.execute(
                "INSERT INTO insider_filings (accession_no, cik, accepted_at, document)"
                " VALUES (%s, %s, %s, 'form4.xml')",
                (acc, cik, when),
            )


def test_reads_listed_form4s_newest_first(conn: psycopg.Connection[Any]) -> None:
    listed(
        conn,
        [
            ("0000021344-26-000177", KO, NOW - timedelta(days=27)),
            ("0000021344-26-000300", KO, NOW - timedelta(days=1)),  # about another issuer
            ("0000021344-26-000400", KO, NOW - timedelta(days=2)),  # gone: 404
            ("0000021344-26-000500", KO, NOW - timedelta(days=3)),  # not XML
            ("0000021344-24-000001", KO, NOW - timedelta(days=500)),  # past the window
        ],
    )
    sec = FakeSec()
    sec.serve(form4_url(KO, "0000021344-26-000177", "form4.xml"), KO_XML)
    sec.serve(form4_url(KO, "0000021344-26-000300", "form4.xml"), OTHER_XML)
    sec.serve(form4_url(KO, "0000021344-26-000500", "form4.xml"), "<html>not a form</html")
    result = run(conn, sec.client(), now=NOW)

    assert result.deleted == 1 and result.pending == 4 and result.read == 4
    assert result.trades == 1 and result.other_issuer == 1 and not result.failed
    assert result.left == 0
    # Newest first, through www.sec.gov's archive paths.
    assert sec.paths()[0] == "/Archives/edgar/data/21344/000002134426000300/form4.xml"
    trade = conn.execute(
        "SELECT cik, owner_name, owner_role, code, shares, price, after_exercise, planned"
        " FROM insider_trades"
    ).fetchall()
    assert trade == [
        (KO, "ARROYO MANUEL", "Executive Vice President", "S", 57581.0, 99.4049, True, False)
    ]
    errors = dict(conn.execute("SELECT accession_no, error FROM insider_filings").fetchall())
    assert errors["0000021344-26-000300"] == "other issuer"
    assert errors["0000021344-26-000177"] is None
    assert errors["0000021344-26-000400"] and errors["0000021344-26-000500"]

    # Nothing left to read the next night.
    again = run(conn, sec.client(), now=NOW + timedelta(days=1))
    assert again.pending == 0 and again.trades == 0


def test_a_failure_is_retried_and_limits_hold(conn: psycopg.Connection[Any]) -> None:
    listed(
        conn,
        [
            ("0000021344-26-000177", KO, NOW - timedelta(days=27)),
            ("0000021344-26-000600", KO, NOW - timedelta(days=5)),
        ],
    )
    sec = FakeSec()
    sec.serve(form4_url(KO, "0000021344-26-000600", "form4.xml"), 500)
    sec.serve(form4_url(KO, "0000021344-26-000177", "form4.xml"), KO_XML)
    first = run(conn, sec.client(), now=NOW, limit=1)
    assert first.pending == 1 and len(first.failed) == 1 and first.left == 2
    sec.serve(form4_url(KO, "0000021344-26-000600", "form4.xml"), OTHER_XML)
    second = run(conn, sec.client(), now=NOW)
    assert second.read == 2 and second.left == 0 and second.trades == 1
