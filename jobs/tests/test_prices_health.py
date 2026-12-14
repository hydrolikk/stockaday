from datetime import date
from typing import Any

import psycopg

from jobs.prices import health, store
from jobs.prices.service import BENCHMARK
from jobs.tests.fake_prices import synthetic_bars

DAY = date(2026, 12, 11)


def setup(conn: psycopg.Connection[Any], n: int, covered: int) -> dict[str, int]:
    ids = {}
    for i in range(n):
        row = conn.execute(
            "INSERT INTO securities (ticker, name, first_listed_seen)"
            " VALUES (%s, 'x', '2026-01-01') RETURNING security_id",
            (f"S{i:03d}",),
        ).fetchone()
        assert row is not None
        ids[f"S{i:03d}"] = row[0]
    with conn.transaction():
        store.upsert_benchmark(conn, BENCHMARK, synthetic_bars(BENCHMARK, "2026-12-01", str(DAY)))
        for t in list(ids)[:covered]:
            store.upsert_bars(conn, ids, synthetic_bars(t, "2026-12-01", str(DAY)))
    return ids


def test_healthy(conn: psycopg.Connection[Any]) -> None:
    setup(conn, 100, 100)
    h = health.check(conn)
    assert h.ok and h.coverage == 1.0 and not h.warnings and h.latest_session == DAY
    assert h.db_bytes > 0 and "daily_prices" in h.table_bytes


def test_coverage_warn_and_fail(conn: psycopg.Connection[Any]) -> None:
    setup(conn, 100, 97)
    h = health.check(conn)
    assert h.ok and h.warnings and h.missing == ["S097", "S098", "S099"]
    conn.execute(
        "DELETE FROM daily_prices WHERE session_date = %s AND security_id IN"
        " (SELECT security_id FROM securities WHERE ticker < 'S003')",
        (DAY,),
    )
    h = health.check(conn)
    assert not h.ok and "coverage 94.0%" in h.failures[0]


def test_new_listings_get_grace_days(conn: psycopg.Connection[Any]) -> None:
    setup(conn, 10, 10)
    conn.execute(
        "INSERT INTO securities (ticker, name, first_listed_seen) VALUES ('NEW', 'x', %s)", (DAY,)
    )
    assert health.check(conn).expected == 10


def test_sanity_checks(conn: psycopg.Connection[Any]) -> None:
    ids = setup(conn, 30, 30)
    conn.execute(
        "UPDATE daily_prices SET high = low * 0.5 WHERE session_date = %s AND security_id = %s",
        (DAY, ids["S000"]),
    )
    conn.execute(
        "UPDATE daily_prices SET close = close * 3, high = high * 3"
        " WHERE session_date = %s AND security_id = %s",
        (DAY, ids["S001"]),
    )
    h = health.check(conn)
    assert h.ok and h.sanity == ["S000 (ohlc)", "S001 (move>80%)"]
    conn.execute(
        "INSERT INTO corporate_actions VALUES (%s, %s, 'split', 0.333)", (ids["S001"], DAY)
    )
    assert health.check(conn).sanity == ["S000 (ohlc)"]  # explained by a split
    conn.execute("UPDATE daily_prices SET high = low * 0.5 WHERE session_date = %s", (DAY,))
    assert not health.check(conn).ok  # more than 20 stocks broken


def test_no_benchmark_fails(conn: psycopg.Connection[Any]) -> None:
    assert not health.check(conn).ok


def test_stocks_first_seen_today_count_once_they_have_prices(conn: psycopg.Connection[Any]) -> None:
    setup(conn, 5, 5)
    conn.execute("UPDATE securities SET first_listed_seen = %s", (DAY,))
    h = health.check(conn)
    assert h.expected == 5 and h.coverage == 1.0
