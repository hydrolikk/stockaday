"""The stats job end to end: SEC data from the fake + seeded prices -> key_stats."""

from datetime import date, timedelta
from typing import Any

import psycopg
import pytest

from jobs.sec.service import SecConfig
from jobs.sec.service import run as run_sec
from jobs.stats.service import run as run_stats
from jobs.tests.test_sec_service import NOW, TODAY, fake, universe

LAST = date(2026, 12, 11)


def seed_prices(conn: psycopg.Connection[Any], ticker: str, close: float = 70.0) -> None:
    """400 weekday sessions ending 11 Dec 2026; known last two closes and volumes."""
    with conn.transaction():
        sid = conn.execute("SELECT security_id FROM securities WHERE ticker = %s", (ticker,))
        row = sid.fetchone()
        assert row is not None
        d, n = LAST, 0
        while n < 400:
            if d.weekday() < 5:
                c = close if n == 0 else close - 1 if n == 1 else 60.0 + (n % 7)
                vol = 1_000_000 * (1 + n % 3)
                conn.execute(
                    "INSERT INTO daily_prices VALUES (%s, %s, %s, %s, %s, %s, %s)",
                    (row[0], d, c, c + 0.5 if n != 30 else 90.0, c - 0.5, c, vol),
                )
                n += 1
            d -= timedelta(days=1)


def stats(conn: psycopg.Connection[Any], ticker: str) -> dict[str, Any]:
    cur = conn.execute(
        "SELECT k.* FROM key_stats k JOIN securities s USING (security_id) WHERE s.ticker = %s",
        (ticker,),
    )
    row = cur.fetchone()
    assert row is not None and cur.description is not None
    return {c.name: v for c, v in zip(cur.description, row, strict=True)}


def test_key_stats(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    run_sec(conn, fake().client(), SecConfig(), TODAY, now=NOW)
    for t in ("KO", "BRK.A", "BRK.B", "TSM", "NOCIK"):
        seed_prices(conn, t)
    result = run_stats(conn)
    assert result.stocks == 6 and result.without_prices == 1  # CNQ has no prices
    assert result.by_status == {"ok": 1, "multi_class": 2, "foreign_filer": 1, "missing": 1}

    ko = stats(conn, "KO")
    assert ko["fundamentals_status"] == "ok" and ko["as_of_session"] == LAST
    assert ko["shares_outstanding"] == 4_301_902_335
    assert ko["shares_as_of"] == date(2026, 10, 26)
    assert ko["market_cap"] == pytest.approx(70.0 * 4_301_902_335)
    assert ko["eps_ttm"] == pytest.approx(3.40, rel=1e-6)
    assert ko["pe_ttm"] == pytest.approx(70.0 / 3.40, rel=1e-6)
    assert ko["eps_basis"] == "diluted"
    assert (ko["latest_report_form"], ko["latest_report_filed"]) == ("10-Q", date(2026, 10, 28))
    # Price figures (same definitions as the website and jobs.inspect).
    assert ko["last_close"] == 70.0 and ko["change_1d"] == pytest.approx(70 / 69 - 1)
    assert ko["latest_volume"] == 1_000_000
    assert ko["avg_volume_3m"] == 2_000_000  # 63 sessions cycling 1M, 2M, 3M
    assert ko["high_52w"] == 90.0  # session n=30 is within the last 365 days

    for t in ("BRK.A", "BRK.B"):
        brk = stats(conn, t)
        assert brk["fundamentals_status"] == "multi_class" and brk["market_cap"] is None
    tsm = stats(conn, "TSM")
    assert tsm["fundamentals_status"] == "foreign_filer" and tsm["pe_ttm"] is None
    assert stats(conn, "NOCIK")["fundamentals_status"] == "missing"


def test_split_after_the_share_count(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    run_sec(conn, fake().client(), SecConfig(tickers=["KO"]), TODAY, now=NOW)
    seed_prices(conn, "KO", close=35.0)
    with conn.transaction():
        conn.execute(
            "INSERT INTO corporate_actions SELECT security_id, '2026-12-01', 'split', 2.0"
            " FROM securities WHERE ticker = 'KO'"
        )
    run_stats(conn)
    ko = stats(conn, "KO")
    assert ko["shares_outstanding"] == 2 * 4_301_902_335
    assert ko["eps_ttm"] == pytest.approx(1.70, rel=1e-6)  # every quarter filed pre-split
    assert ko["market_cap"] == pytest.approx(35.0 * 2 * 4_301_902_335)  # unchanged value
    assert ko["pe_ttm"] == pytest.approx(35.0 / 1.70, rel=1e-6)


def test_rerun_replaces_rows_and_keeps_delisted(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    run_sec(conn, fake().client(), SecConfig(), TODAY, now=NOW)
    seed_prices(conn, "KO")
    seed_prices(conn, "TSM")
    run_stats(conn)
    with conn.transaction():
        conn.execute(
            "UPDATE securities SET is_active = false, delisted_on = %s WHERE ticker = 'TSM'",
            (TODAY,),
        )
    run_stats(conn)
    n = conn.execute("SELECT count(*) FROM key_stats").fetchone()
    assert n is not None and n[0] == 2  # TSM's last row is kept for its page
