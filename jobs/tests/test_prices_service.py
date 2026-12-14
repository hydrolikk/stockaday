"""Backfill / nightly / retries / splits / compaction, against Postgres with a fake provider."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import pandas as pd
import psycopg
import pytest

from jobs.prices import store
from jobs.prices.service import BENCHMARK, RunConfig, fetch_with_retry, run
from jobs.tests.fake_prices import FakePriceProvider, synthetic_bars

TODAY = date(2026, 12, 11)  # a Friday
NO_WAIT = (0.0, 0.0, 0.0)


def cfg(mode: str, **kw: Any) -> RunConfig:
    return RunConfig(mode=mode, pause=(0.0, 0.0), waits=NO_WAIT, **kw)


def add_securities(conn: psycopg.Connection[Any], *tickers: str) -> dict[str, int]:
    ids = {}
    for t in tickers:
        row = conn.execute(
            "INSERT INTO securities (ticker, name, first_listed_seen)"
            " VALUES (%s, %s, '2026-01-01') RETURNING security_id",
            (t, t),
        ).fetchone()
        assert row is not None
        ids[t] = row[0]
    conn.commit()
    return ids


def provider(*tickers: str, start: str = "2019-01-01") -> FakePriceProvider:
    p = FakePriceProvider()
    p.add(BENCHMARK, start, str(TODAY), base=4000)
    for t in tickers:
        p.add(t, start, str(TODAY))
    return p


def count(conn: psycopg.Connection[Any], sql: str, *args: Any) -> Any:
    row = conn.execute(sql, args).fetchone()
    assert row is not None
    return row[0]


def test_backfill_full_history_with_compaction(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "KO", "AA")
    p = provider("KO", "AA")
    p.add_action("KO", date(2026, 12, 1), "dividend", 0.53)
    result = run(conn, p, cfg("backfill"), TODAY)

    assert sorted(result.full_ok) == ["AA", "KO"] and not result.failed
    assert all(c.start is None for c in p.calls)  # full history requested
    cutoff_week = date(2021, 11, 8)  # Monday of the week holding TODAY - 5y - 30d
    oldest_daily = count(
        conn, "SELECT min(session_date) FROM daily_prices WHERE security_id=%s", ids["KO"]
    )
    assert oldest_daily == cutoff_week
    newest_weekly = count(
        conn, "SELECT max(week_end) FROM weekly_prices WHERE security_id=%s", ids["KO"]
    )
    assert newest_weekly == cutoff_week - timedelta(days=3)  # Friday before
    assert count(conn, "SELECT count(*) FROM corporate_actions") == 1
    assert count(conn, "SELECT count(*) FROM benchmark_prices") == len(p.bars[BENCHMARK])
    st = conn.execute(
        "SELECT last_success_session, needs_full_refetch, consecutive_failures"
        " FROM price_fetch_status WHERE security_id = %s",
        (ids["KO"],),
    ).fetchone()
    assert st == (TODAY, False, 0)

    again = run(conn, p, cfg("backfill"), TODAY)  # re-running is a no-op
    assert again.requested == 2 and not again.full_ok and again.rows_written == 0


def test_nightly_fetches_only_recent_days_and_applies_corrections(
    conn: psycopg.Connection[Any],
) -> None:
    ids = add_securities(conn, "KO")
    p = provider("KO", start="2026-01-01")
    run(conn, p, cfg("backfill"), date(2026, 12, 9))
    # The provider revises the 9 Dec close and adds 10 and 11 Dec.
    bars = p.bars["KO"].set_index("session_date")
    bars.loc[date(2026, 12, 9), "close"] = 123.0
    p.bars["KO"] = bars.reset_index()[p.bars["KO"].columns]
    p.calls.clear()

    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.incremental_ok == 1 and not result.full_ok
    ko_call = next(c for c in p.calls if c.symbols == ["KO"])
    assert ko_call.start == date(2026, 12, 9) - timedelta(days=10) and ko_call.end == TODAY
    closes = dict(
        conn.execute(
            "SELECT session_date, close FROM daily_prices WHERE security_id = %s"
            " AND session_date >= '2026-12-09'",
            (ids["KO"],),
        ).fetchall()
    )
    assert closes[date(2026, 12, 9)] == pytest.approx(123.0)
    assert set(closes) == {date(2026, 12, 9), date(2026, 12, 10), date(2026, 12, 11)}


def test_failure_is_recorded_and_retried_first_next_night(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "AA", "KO", "ZZ")
    p = provider("AA", "KO", "ZZ", start="2026-06-01")
    p.fail_times["ZZ"] = -1  # fails every attempt tonight
    result = run(conn, p, cfg("backfill"), TODAY)
    assert list(result.failed) == ["ZZ"]
    zz_calls = [c for c in p.calls if "ZZ" in c.symbols]
    assert len(zz_calls) == 5  # 1 + 3 retries in the batch, then once on its own
    st = conn.execute(
        "SELECT consecutive_failures, needs_full_refetch, last_error"
        " FROM price_fetch_status WHERE security_id = %s",
        (ids["ZZ"],),
    ).fetchone()
    assert st == (1, True, "simulated: no data")

    p.fail_times["ZZ"] = 0
    p.calls.clear()
    nxt = run(conn, p, cfg("nightly", batch_size=1), TODAY)
    stock_calls = [c.symbols for c in p.calls if c.symbols != [BENCHMARK]]
    assert stock_calls[0] == ["ZZ"]  # last night's failure goes first
    assert nxt.full_ok == ["ZZ"] and not nxt.failed
    assert (
        count(
            conn,
            "SELECT consecutive_failures FROM price_fetch_status WHERE security_id = %s",
            ids["ZZ"],
        )
        == 0
    )


def test_new_split_triggers_full_redownload(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "NVDA")
    p = provider("NVDA", start="2026-01-01")
    run(conn, p, cfg("backfill"), date(2026, 12, 9))
    # A 10-for-1 split on 10 Dec: the provider now serves the whole history divided by 10.
    p.bars["NVDA"] = synthetic_bars("NVDA", "2026-01-01", str(TODAY), base=10.0)
    p.add_action("NVDA", date(2026, 12, 10), "split", 10.0)
    p.calls.clear()

    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.new_splits == ["NVDA"] and result.full_ok == ["NVDA"]
    assert [c.start for c in p.calls if c.symbols == ["NVDA"]] == [date(2026, 11, 29), None]
    first = count(
        conn,
        "SELECT close FROM daily_prices WHERE security_id = %s ORDER BY session_date LIMIT 1",
        ids["NVDA"],
    )
    assert first == pytest.approx(10.0)  # old history re-downloaded on the new scale
    assert count(conn, "SELECT count(*) FROM corporate_actions WHERE action = 'split'") == 1


def test_known_split_does_not_retrigger(conn: psycopg.Connection[Any]) -> None:
    add_securities(conn, "NVDA")
    p = provider("NVDA", start="2026-01-01")
    p.add_action("NVDA", date(2026, 12, 8), "split", 2.0)
    run(conn, p, cfg("backfill"), date(2026, 12, 9))
    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.new_splits == [] and result.incremental_ok == 1


def test_nightly_caps_full_downloads(conn: psycopg.Connection[Any]) -> None:
    add_securities(conn, "A1", "A2", "A3")
    p = provider("A1", "A2", "A3", start="2026-11-01")
    result = run(conn, p, cfg("nightly", max_full=2), TODAY)
    assert len(result.full_ok) == 2 and result.deferred_full == 1


def test_benchmark_failure_stops_the_run(conn: psycopg.Connection[Any]) -> None:
    add_securities(conn, "KO")
    p = provider("KO")
    p.fail_times[BENCHMARK] = -1
    with pytest.raises(RuntimeError, match="benchmark"):
        run(conn, p, cfg("nightly"), TODAY)


def test_retry_after_exceptions_then_singles() -> None:
    p = provider("KO", "AA", start="2026-12-01")
    p.raise_times = 2
    waits: list[float] = []
    batch = fetch_with_retry(p, ["KO", "AA"], None, TODAY, (2.0, 8.0, 32.0), waits.append)
    assert not batch.errors and set(batch.bars["symbol"]) == {"KO", "AA"}
    assert len(waits) == 2 and waits[0] < waits[1]  # increasing waits

    p.fail_times["AA"] = 4  # fails the 4 batch attempts, then succeeds alone
    batch = fetch_with_retry(p, ["KO", "AA"], None, TODAY, NO_WAIT, lambda s: None)
    assert not batch.errors and p.calls[-1].symbols == ["AA"]


def test_compaction_aggregates_weeks(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "KO")
    rows = pd.DataFrame(
        {
            "symbol": "KO",
            "session_date": [
                date(2020, 1, 6),
                date(2020, 1, 7),
                date(2020, 1, 10),
                date(2020, 1, 13),
            ],
            "open": [10.0, 11.0, 12.0, 13.0],
            "high": [15.0, 16.0, 14.0, 13.5],
            "low": [9.0, 8.0, 11.0, 12.5],
            "close": [11.0, 12.0, 13.0, 13.2],
            "volume": [100, 200, 300, 400],
        }
    )
    with conn.transaction():
        store.upsert_bars(conn, ids, rows)
        moved = store.compact(conn, date(2020, 1, 14))  # cutoff in the week of 13 Jan
    assert moved == 3
    week = conn.execute(
        "SELECT week_end, open, high, low, close, volume FROM weekly_prices"
    ).fetchall()
    assert week == [(date(2020, 1, 10), 10.0, 16.0, 8.0, 13.0, 600)]
    assert count(conn, "SELECT count(*) FROM daily_prices") == 1  # the 13 Jan week stays daily


def test_invalid_rows_are_skipped(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "KO")
    rows = synthetic_bars("KO", "2026-12-07", "2026-12-09")
    rows.loc[1, "close"] = float("nan")
    rows.loc[2, "low"] = 0.0
    with conn.transaction():
        assert store.upsert_bars(conn, ids, rows) == 1
