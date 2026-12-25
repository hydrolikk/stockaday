"""Scoring the up-or-down votes (SPEC §5.11)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import psycopg
import pytest

from jobs.sessions import SessionCalendar
from jobs.votes import xp
from jobs.votes.__main__ import score
from jobs.votes.service import VOID_AFTER_DAYS, outcome, run, window


def weekdays(start: date, end: date) -> list[date]:
    out, d = [], start
    while d <= end:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


HOLIDAY = date(2026, 12, 25)  # a Friday
CAL = SessionCalendar([d for d in weekdays(date(2026, 11, 2), date(2027, 1, 29)) if d != HOLIDAY])


def test_window_is_one_week_from_the_close_before_the_pick() -> None:
    # Wednesday pick: Tuesday's close to the next Tuesday's.
    w = window(CAL, date(2026, 12, 2))
    assert (w.start, w.end) == (date(2026, 12, 1), date(2026, 12, 8))
    # Monday and Sunday picks both start from Friday's close.
    assert window(CAL, date(2026, 12, 7)).start == date(2026, 12, 4)
    assert window(CAL, date(2026, 12, 6)) == window(CAL, date(2026, 12, 7))
    # The end falls on a holiday (Friday Dec 25): the session before it.
    assert window(CAL, date(2026, 12, 21)) == type(w)(date(2026, 12, 18), date(2026, 12, 24))
    # The start falls after a holiday: Saturday Dec 26 starts from Thursday Dec 24.
    assert window(CAL, date(2026, 12, 26)).start == date(2026, 12, 24)
    # Beyond the stored calendar, weekdays less the holidays stand in.
    late = window(CAL, date(2027, 2, 10))
    assert (late.start, late.end) == (date(2027, 2, 9), date(2027, 2, 16))
    # Good Friday 2027 is Mar 26.
    assert window(CAL, date(2027, 3, 20)).end == date(2027, 3, 25)


def test_window_knows_a_holiday_before_the_next_session_is_stored() -> None:
    """A week ending on Christmas is over on Dec 24, without waiting for Monday's session."""
    eve = SessionCalendar(weekdays(date(2026, 11, 2), date(2026, 12, 24)))
    for pick in (date(2026, 12, 19), date(2026, 12, 20), date(2026, 12, 21)):
        assert window(eve, pick) == window(CAL, pick)
        assert window(eve, pick).end == eve.latest
    # Before Dec 24's prices are stored the week is not over; Dec 22's ends on Monday.
    assert window(SessionCalendar(eve.sessions[:-1]), date(2026, 12, 21)).end == date(2026, 12, 24)
    assert window(eve, date(2026, 12, 22)).end == date(2026, 12, 28)
    # Saturday Dec 26 starts from Dec 24, and its week ends on Dec 31: New Year's Day is closed.
    w = window(eve, date(2026, 12, 26))
    assert (w.start, w.end) == (date(2026, 12, 24), date(2026, 12, 31))


def test_outcome() -> None:
    assert outcome(10.0, 10.5) == "up"
    assert outcome(10.0, 9.5) == "down"
    assert outcome(10.0, 10.0) == "flat"


Closes = dict[int, dict[date, float]]


def _seed(conn: psycopg.Connection[Any], sessions: list[date], closes: Closes) -> None:
    conn.execute(
        "INSERT INTO benchmark_prices (symbol, session_date, close)"
        " SELECT '^GSPC', d, 100 FROM unnest(%s::date[]) d",
        (sessions,),
    )
    for sid, by_date in closes.items():
        conn.execute(
            "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
            " VALUES (%s, %s, %s, '2020-01-01')",
            (sid, f"T{sid}", f"Test {sid}"),
        )
        for d, c in by_date.items():
            conn.execute(
                "INSERT INTO daily_prices (security_id, session_date, open, high, low, close,"
                " volume) VALUES (%s, %s, %s, %s, %s, %s, 1000)",
                (sid, d, c, c, c, c),
            )


def _results(conn: psycopg.Connection[Any], days: int = 7) -> dict[date, tuple[Any, ...]]:
    rows = conn.execute(
        "SELECT pick_date, security_id, start_session, start_close, end_session, end_close, outcome"
        " FROM pick_results WHERE horizon_days = %s ORDER BY pick_date",
        (days,),
    ).fetchall()
    return {r[0]: tuple(r[1:]) for r in rows}


def test_run_scores_finished_weeks_only(conn: psycopg.Connection[Any]) -> None:
    sessions = weekdays(date(2026, 11, 2), date(2026, 12, 11))
    up = {d: 10.0 + i for i, d in enumerate(sessions)}
    down = {d: 50.0 - i for i, d in enumerate(sessions)}
    flat = {d: 7.0 for d in sessions}
    halted = {d: 5.0 for d in sessions if d <= date(2026, 11, 20)}  # no prices after Nov 20
    _seed(conn, sessions, {1: up, 2: down, 3: flat, 4: halted})
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " ('2026-11-25', 1, 'random'), ('2026-11-26', 2, 'random'), ('2026-11-27', 3, 'random'),"
        " ('2026-11-24', 4, 'random'), ('2026-12-07', 1, 'random')"
    )
    first = run(conn, date(2026, 12, 12))
    got = _results(conn)
    # Nov 25 (Wed): Tue Nov 24 -> Tue Dec 1.
    assert got[date(2026, 11, 25)] == (
        1,
        date(2026, 11, 24),
        up[date(2026, 11, 24)],
        date(2026, 12, 1),
        up[date(2026, 12, 1)],
        "up",
    )
    assert got[date(2026, 11, 26)][-1] == "down"
    assert got[date(2026, 11, 27)][-1] == "flat"
    # The halted stock waits. The Dec 7 pick (Monday: Fri Dec 4 -> Fri Dec 11) is scored, as
    # Dec 11 is stored.
    assert date(2026, 11, 24) not in got
    assert got[date(2026, 12, 7)][1:] == (
        date(2026, 12, 4),
        up[date(2026, 12, 4)],
        date(2026, 12, 11),
        up[date(2026, 12, 11)],
        "up",
    )
    # The 90-day votes of all five picks wait.
    assert first.scored == {"7d up": 2, "7d down": 1, "7d flat": 1} and first.pending == 6

    # Nothing is scored twice; the halted pick turns void a month after its week.
    end = window(SessionCalendar(sessions), date(2026, 11, 24)).end
    assert run(conn, end + timedelta(days=VOID_AFTER_DAYS)).scored == {}
    later = run(conn, end + timedelta(days=VOID_AFTER_DAYS + 1))
    assert later.scored == {"7d void": 1}
    assert _results(conn)[date(2026, 11, 24)][-1] == "void"


def test_run_waits_for_the_end_session_and_a_split_refetch(conn: psycopg.Connection[Any]) -> None:
    sessions = weekdays(date(2026, 11, 2), date(2026, 12, 7))
    _seed(conn, sessions, {1: {d: 10.0 + i for i, d in enumerate(sessions)}})
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " ('2026-12-02', 1, 'random'), ('2026-11-25', 1, 'random')"
    )
    conn.execute(
        "INSERT INTO price_fetch_status (security_id, needs_full_refetch) VALUES (1, true)"
    )
    r = run(conn, date(2026, 12, 8))
    # Dec 2's week ends Dec 8, not stored yet; Nov 25 waits for the refetch.
    assert r.scored == {} and r.pending == 4  # with both 90-day votes
    conn.execute("UPDATE price_fetch_status SET needs_full_refetch = false")
    r = run(conn, date(2026, 12, 8))
    assert r.scored == {"7d up": 1} and r.pending == 3
    assert list(_results(conn)) == [date(2026, 11, 25)]


def test_run_scores_a_week_that_ends_on_a_holiday_the_same_night(
    conn: psycopg.Connection[Any],
) -> None:
    sessions = weekdays(date(2026, 12, 14), date(2026, 12, 23))
    closes = {d: 10.0 + i for i, d in enumerate([*sessions, date(2026, 12, 24)])}
    _seed(conn, sessions, {1: {d: closes[d] for d in sessions}})
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " ('2026-12-19', 1, 'random'), ('2026-12-22', 1, 'random')"
    )
    assert run(conn, date(2026, 12, 24)).scored == {}  # Dec 24's session is not stored yet
    eve = date(2026, 12, 24)
    conn.execute("INSERT INTO benchmark_prices VALUES ('^GSPC', %s, 100)", (eve,))
    conn.execute(
        "INSERT INTO daily_prices (security_id, session_date, open, high, low, close, volume)"
        " VALUES (1, %s, %s, %s, %s, %s, 1000)",
        (eve, *[closes[eve]] * 4),
    )
    assert run(conn, date(2026, 12, 25)).scored == {"7d up": 1}
    assert _results(conn)[date(2026, 12, 19)][1:4:2] == (date(2026, 12, 18), eve)


def test_window_90_days() -> None:
    cal = SessionCalendar(weekdays(date(2026, 1, 5), date(2026, 6, 30)))
    # Wed Feb 4: Tue Feb 3 -> 90 days later is Mon May 4.
    w = window(cal, date(2026, 2, 4), 90)
    assert (w.start, w.end) == (date(2026, 2, 3), date(2026, 5, 4))
    # A Monday pick starts on Fri Jan 30; 90 days later is Thu Apr 30.
    assert window(cal, date(2026, 2, 2), 90).end == date(2026, 4, 30)
    # A Tuesday pick starts Mon Feb 9; 90 days later is Sun May 10: the Friday before.
    assert window(cal, date(2026, 2, 10), 90) == type(w)(date(2026, 2, 9), date(2026, 5, 8))


def test_run_scores_each_horizon_on_its_own(conn: psycopg.Connection[Any]) -> None:
    sessions = weekdays(date(2026, 1, 5), date(2026, 5, 8))
    # Up for its first month, then down below the start: the week says up, 90 days says down.
    closes = {d: 20.0 + i if i < 20 else 60.0 - i for i, d in enumerate(sessions)}
    first = [d for d in sessions if d <= date(2026, 1, 30)]
    _seed(conn, first, {1: {d: closes[d] for d in first}})
    conn.execute("INSERT INTO stock_of_the_day VALUES ('2026-01-07', 1, 'random')")
    early = run(conn, date(2026, 2, 1))
    assert early.scored == {"7d up": 1} and early.pending == 1

    rest = [d for d in sessions if d > date(2026, 1, 30)]
    conn.execute(
        "INSERT INTO benchmark_prices (symbol, session_date, close)"
        " SELECT '^GSPC', d, 100 FROM unnest(%s::date[]) d",
        (rest,),
    )
    for d in rest:
        c = closes[d]
        conn.execute(
            "INSERT INTO daily_prices (security_id, session_date, open, high, low, close,"
            " volume) VALUES (1, %s, %s, %s, %s, %s, 1000)",
            (d, c, c, c, c),
        )
    late = run(conn, date(2026, 5, 9))
    assert late.scored == {"90d down": 1} and late.pending == 0
    got = _results(conn, 90)[date(2026, 1, 7)]
    assert got[1:] == (
        date(2026, 1, 6),
        closes[date(2026, 1, 6)],
        date(2026, 4, 6),
        closes[date(2026, 4, 6)],
        "down",
    )


def test_a_scored_call_and_its_xp_appear_together(
    conn: psycopg.Connection[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The website reveals a call once it is scored (SPEC §5.11), so its XP must be there too."""
    sessions = weekdays(date(2026, 11, 2), date(2026, 12, 11))
    _seed(conn, sessions, {1: {d: 10.0 + i for i, d in enumerate(sessions)}})
    conn.execute("INSERT INTO app_users (user_id, email) VALUES ('a', 'a@example.com')")
    conn.execute("INSERT INTO stock_of_the_day VALUES ('2026-11-25', 1, 'random')")
    conn.execute(
        "INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)"
        " VALUES ('a', '2026-11-25', 7, 'up')"
    )

    # When the XP step fails, the score is not kept either: the next run does both.
    def fail(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("no XP")

    with monkeypatch.context() as m:
        m.setattr(xp, "run", fail)
        with pytest.raises(RuntimeError):
            score(conn, date(2026, 12, 2))
    assert _results(conn) == {}

    result, awards = score(conn, date(2026, 12, 2))
    assert result.scored == {"7d up": 1} and awards.awarded == {"right": 1}
    times = conn.execute("SELECT resolved_at FROM pick_results").fetchall()
    assert times == conn.execute("SELECT created_at FROM xp_events").fetchall()


def test_new_accounts_have_seen_every_result_so_far(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (1, 'T1', 'Test 1', '2020-01-01')"
    )
    conn.execute("INSERT INTO stock_of_the_day VALUES ('2026-11-25', 1, 'random')")
    conn.execute(
        "INSERT INTO pick_results (pick_date, security_id, outcome) VALUES ('2026-11-25', 1, 'up')"
    )
    conn.execute("INSERT INTO app_users (user_id, email) VALUES ('a', 'a@example.com')")
    unseen = conn.execute(
        "SELECT count(*) FROM app_users u JOIN pick_results r ON r.resolved_at > u.results_seen_at"
    ).fetchone()
    assert unseen == (0,)
