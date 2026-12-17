"""The public demo's simulated data (SPEC §5.5)."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

import psycopg
import pytest

from jobs.demo import __main__ as cli
from jobs.demo import service
from jobs.demo.companies import CIK_BASE, COMPANIES
from jobs.demo.generate import build, latest_session, sessions

THROUGH = date(2026, 12, 11)


def test_later_builds_only_add_days() -> None:
    a = build(date(2026, 6, 30))
    b = build(THROUGH)
    old = {r[:2]: r for r in a.daily_prices}
    later = {r[:2]: r for r in b.daily_prices if r[:2] in old}
    assert later == old
    assert {repr(f) for f in a.filings} <= {repr(f) for f in b.filings}
    assert len(b.daily_prices) > len(a.daily_prices)


def test_six_sectors_of_six(conn: psycopg.Connection[Any]) -> None:
    sectors = [
        conn.execute("SELECT sic_sector(%s::smallint)", (c.sic,)).fetchone()[0]  # type: ignore[index]
        for c in COMPANIES
    ]
    assert sectors == [c.sector.name for c in COMPANIES]
    assert sorted(sectors.count(s) for s in set(sectors)) == [6] * 6
    assert len({c.ticker for c in COMPANIES}) == 36
    assert min(c.cik for c in COMPANIES) > CIK_BASE


def test_prices_are_sane() -> None:
    data = build(THROUGH)
    for _, _, o, h, low, c, v in data.daily_prices:
        assert 0 < low <= min(o, c) and max(o, c) <= h and v > 0
    assert [r[1] for r in data.benchmark_prices] == sessions(date(2021, 1, 4), THROUGH)


def test_latest_session() -> None:
    # Before the 16:00 New York close: the day before. Saturday: Friday.
    assert latest_session(datetime(2026, 12, 15, 20, 0, tzinfo=UTC)) == date(2026, 12, 14)
    assert latest_session(datetime(2026, 12, 15, 21, 5, tzinfo=UTC)) == date(2026, 12, 15)
    assert latest_session(datetime(2026, 12, 19, 12, 0, tzinfo=UTC)) == date(2026, 12, 18)


def test_run_builds_a_working_demo(conn: psycopg.Connection[Any]) -> None:
    result = service.run(conn, THROUGH, date(2026, 12, 12))
    assert result.stocks == 36
    rows = conn.execute(
        "SELECT fundamentals_status, market_cap > 0, pe_ttm > 0 FROM key_stats"
    ).fetchall()
    assert rows == [("ok", True, True)] * 36
    statuses = conn.execute(
        "SELECT DISTINCT v->>'status' FROM analytics_latest, jsonb_each(metrics) AS m(k, v)"
    ).fetchall()
    assert statuses == [("ok",)]
    picks = [r[0] for r in conn.execute("SELECT pick_date FROM stock_of_the_day ORDER BY 1")]
    assert picks[-2:] == [date(2026, 12, 12), date(2026, 12, 13)]
    assert conn.execute("SELECT count(*) FROM stock_summaries").fetchone() == (36,)
    # A second night rebuilds in place.
    service.run(conn, date(2026, 12, 14), date(2026, 12, 15))
    assert conn.execute("SELECT max(session_date) FROM daily_prices").fetchone() == (
        date(2026, 12, 14),
    )


def test_refuses_a_real_database(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO securities (ticker, name, cik, first_listed_seen)"
        " VALUES ('KO', 'Coca-Cola', 21344, '2026-01-01')"
    )
    with pytest.raises(service.NotADemoDatabase):
        service.run(conn, THROUGH, THROUGH)
    assert conn.execute("SELECT count(*) FROM securities").fetchone() == (1,)


def test_cli_refuses_the_real_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://x@localhost/real")
    monkeypatch.setenv("DEMO_DATABASE_URL", "postgresql://x@localhost/real")
    assert cli.main([]) == 2
