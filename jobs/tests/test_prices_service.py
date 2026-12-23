"""Backfill / nightly / retries / splits / compaction, against Postgres with a fake provider."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pandas as pd
import psycopg
import pytest

from jobs.prices import store
from jobs.prices.service import (
    BENCHMARK,
    GAP_MAX_SECONDS,
    RunConfig,
    fetch_with_retry,
    fill_gaps,
    load_targets,
    run,
    unfinished_session,
)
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


@pytest.mark.parametrize(
    "utc,expected",
    [
        ("2026-12-14T19:00", date(2026, 12, 14)),  # 14:00 in New York (EST): still trading
        ("2026-12-14T22:30", None),  # 17:30 EST: final
        ("2026-07-01T20:30", date(2026, 7, 1)),  # 16:30 EDT: inside the margin
        ("2026-07-01T21:30", None),  # 17:30 EDT
        ("2026-12-15T03:00", None),  # 22:00 EST on the 14th
    ],
)
def test_unfinished_session(utc: str, expected: date | None) -> None:
    now = datetime.fromisoformat(utc).replace(tzinfo=UTC)
    assert unfinished_session(now) == expected


def test_running_during_market_hours_skips_todays_partial_bar(
    conn: psycopg.Connection[Any],
) -> None:
    ids = add_securities(conn, "KO")
    p = provider("KO", start="2026-11-01")
    during = datetime(2026, 12, 11, 18, 0, tzinfo=UTC)  # 13:00 New York
    run(conn, p, cfg("backfill"), TODAY, now=during)
    last = count(
        conn, "SELECT max(session_date) FROM daily_prices WHERE security_id = %s", ids["KO"]
    )
    assert last == date(2026, 12, 10)
    assert count(conn, "SELECT max(session_date) FROM benchmark_prices") == date(2026, 12, 10)
    # After the close, tonight's run picks the day up.
    run(conn, p, cfg("nightly"), TODAY)
    assert count(conn, "SELECT max(session_date) FROM daily_prices") == TODAY


def test_full_history_leaves_no_dead_rows(conn: psycopg.Connection[Any]) -> None:
    add_securities(conn, "KO")
    run(conn, provider("KO", start="2010-01-01"), cfg("backfill"), TODAY)
    conn.commit()
    deleted = count(
        conn,
        "SELECT n_tup_del + n_tup_upd FROM pg_stat_xact_user_tables WHERE relname = 'daily_prices'",
    )
    assert deleted in (0, None)
    weeks = count(conn, "SELECT count(*) FROM weekly_prices")
    assert 600 < weeks < 620  # 2010-01 .. 2021-11, one row per week


class RunnerKilled(BaseException):
    """Stands in for the job being stopped mid-run (timeout, cancelled workflow)."""


def test_backfill_keeps_finished_batches_when_killed(
    conn: psycopg.Connection[Any], database_url: str
) -> None:
    ids = add_securities(conn, "KO", "AA")
    p = provider("KO", "AA")
    fetch = p.fetch
    stock_batches = 0

    def dies_on_second_stock_batch(symbols: Any, start: Any, end: Any) -> Any:
        nonlocal stock_batches
        if BENCHMARK not in symbols:
            stock_batches += 1
            if stock_batches == 2:
                raise RunnerKilled
        return fetch(symbols, start, end)

    p.fetch = dies_on_second_stock_batch  # type: ignore[method-assign]
    with pytest.raises(RunnerKilled):
        run(conn, p, cfg("backfill", batch_size=1), TODAY)

    # Another session sees the first batch even though the run never finished.
    sql = "SELECT count(*) FROM daily_prices WHERE security_id = %s"
    with psycopg.connect(database_url) as other:
        saved = sorted(count(other, sql, sid) > 0 for sid in ids.values())
        assert saved == [False, True]
        assert count(other, "SELECT count(*) FROM benchmark_prices") > 0


def test_a_batch_is_written_whole_with_its_failures_and_splits_apart(
    conn: psycopg.Connection[Any],
) -> None:
    ids = add_securities(conn, "AA", "BB", "CC", "DD")
    p = provider("AA", "BB", "CC", "DD", start="2026-01-01")
    run(conn, p, cfg("backfill"), date(2026, 12, 9))
    p.add_action("AA", date(2026, 12, 10), "dividend", 0.2)
    p.add_action("BB", date(2026, 12, 10), "split", 2.0)
    p.fail_times["CC"] = -1
    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.incremental_ok == 2 and list(result.failed) == ["CC"]
    assert result.new_splits == ["BB"] and result.full_ok == ["BB"]
    latest = dict(
        conn.execute("SELECT security_id, last_success_session FROM price_fetch_status").fetchall()
    )
    assert latest == {
        ids["AA"]: TODAY, ids["BB"]: TODAY, ids["CC"]: date(2026, 12, 9), ids["DD"]: TODAY,
    }  # fmt: skip
    assert conn.execute(
        "SELECT security_id, action FROM corporate_actions ORDER BY 1"
    ).fetchall() == [(ids["AA"], "dividend"), (ids["BB"], "split")]


def test_stops_asking_a_provider_that_stopped_answering(conn: psycopg.Connection[Any]) -> None:
    tickers = [f"S{i}" for i in range(8)]
    add_securities(conn, *tickers)
    p = provider(*tickers, start="2026-06-01")
    for t in tickers[2:]:
        p.fail_times[t] = -1
    result = run(conn, p, cfg("backfill", batch_size=1), TODAY)
    assert result.full_ok == ["S0", "S1"]
    assert list(result.failed) == ["S2", "S3", "S4"] and result.not_tried == 3
    assert result.stats()["not_tried"] == 3


# --- Sessions the daily history lacks (fill_gaps) -------------------------------------------------


def late_provider(*tickers: str) -> FakePriceProvider:
    """Daily history up to TODAY, but with nothing for TODAY yet; hourly prices have it."""
    p = provider(*tickers, start="2026-01-01")
    p.empty_days = {TODAY}
    for s in (BENCHMARK, *tickers):
        b = p.bars[s]
        p.hourly[s] = b[b["session_date"] >= TODAY - timedelta(days=4)].assign(volume=1)
    return p


def bar(conn: psycopg.Connection[Any], sid: int, day: date) -> Any:
    return conn.execute(
        "SELECT close, volume FROM daily_prices WHERE security_id = %s AND session_date = %s",
        (sid, day),
    ).fetchone()


def test_a_session_missing_from_the_daily_history_is_rebuilt_then_replaced(
    conn: psycopg.Connection[Any],
) -> None:
    ids = add_securities(conn, "AA", "KO")
    p = late_provider("AA", "KO")
    run(conn, p, cfg("backfill"), date(2026, 12, 10))
    assert not p.session_calls  # only the nightly run rebuilds

    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.rebuilt == {str(TODAY): 2} and not result.failed
    assert p.session_calls == [([BENCHMARK], [TODAY]), (["AA", "KO"], [TODAY])]
    close = p.bars["KO"]["close"].iloc[-1]
    assert bar(conn, ids["KO"], TODAY) == (pytest.approx(close), 1)
    assert count(conn, "SELECT max(session_date) FROM benchmark_prices") == TODAY
    assert (
        count(
            conn,
            "SELECT last_success_session FROM price_fetch_status WHERE security_id = %s",
            ids["KO"],
        )
        == TODAY
    )

    # Still nothing the next time: the rebuilt bar stays, and nobody is asked again.
    p.session_calls.clear()
    assert run(conn, p, cfg("nightly"), TODAY).rebuilt == {} and not p.session_calls
    assert bar(conn, ids["KO"], TODAY)[1] == 1
    # Once the daily history has the day, its figures replace the rebuilt ones.
    p.empty_days = set()
    run(conn, p, cfg("nightly"), TODAY)
    assert bar(conn, ids["KO"], TODAY) == (pytest.approx(close), 1_000_000)


def test_a_day_without_an_index_level_is_not_a_session(conn: psycopg.Connection[Any]) -> None:
    ids = add_securities(conn, "KO")
    p = late_provider("KO")
    del p.hourly[BENCHMARK]  # a one-off closing: no index level anywhere
    run(conn, p, cfg("backfill"), date(2026, 12, 10))
    assert run(conn, p, cfg("nightly"), TODAY).rebuilt == {}
    assert p.session_calls == [([BENCHMARK], [TODAY])] and bar(conn, ids["KO"], TODAY) is None


def test_rebuilding_leaves_doubtful_prices_and_untraded_stocks_out(
    conn: psycopg.Connection[Any],
) -> None:
    ids = add_securities(conn, "AA", "HALT", "KO", "OLD")
    p = late_provider("AA", "HALT", "KO", "OLD")
    old = p.bars["OLD"]  # no price for months: not a gap
    p.bars["OLD"] = old[old["session_date"] < date(2026, 6, 1)]
    del p.hourly["HALT"]
    p.hourly["AA"] = p.hourly["AA"].assign(close=1.0)  # another scale: a split, or bad data
    run(conn, p, cfg("backfill"), date(2026, 12, 10))
    p.fail_times = {"OLD": -1}
    result = run(conn, p, cfg("nightly"), TODAY)
    assert result.rebuilt == {str(TODAY): 1}
    assert bar(conn, ids["KO"], TODAY) and not bar(conn, ids["AA"], TODAY)
    assert p.session_calls[1] == (["AA", "HALT", "KO"], [TODAY])


def test_a_few_missing_stocks_are_no_gap(conn: psycopg.Connection[Any]) -> None:
    names = [f"S{i:03d}" for i in range(100)]
    add_securities(conn, *names)
    p = provider(*names, start="2026-11-01")
    p.bars["S000"] = p.bars["S000"].iloc[:-1]  # did not trade today
    run(conn, p, cfg("backfill"), date(2026, 12, 10))
    assert run(conn, p, cfg("nightly"), TODAY).rebuilt == {} and not p.session_calls


def test_rebuilding_stops_when_nothing_answers_or_time_is_up(
    conn: psycopg.Connection[Any],
) -> None:
    names = [f"S{i}" for i in range(6)]
    add_securities(conn, *names)
    p = late_provider(*names)
    run(conn, p, cfg("backfill"), date(2026, 12, 10))
    store.upsert_benchmark(conn, BENCHMARK, p.hourly[BENCHMARK])
    targets = load_targets(conn, cfg("nightly"))
    night = datetime(2026, 12, 12, 2, 0, tzinfo=UTC)
    one = cfg("nightly", batch_size=1)

    ticks = iter([0.0, 1.0, 2.0, GAP_MAX_SECONDS + 1.0])
    done = fill_gaps(conn, p, targets, one, night, lambda _: None, lambda: next(ticks))
    assert done == {str(TODAY): 2}

    p.hourly, p.session_calls = {}, []
    assert fill_gaps(conn, p, targets, one, night, lambda _: None) == {}
    assert len(p.session_calls) == 3  # MAX_DEAD_BATCHES
