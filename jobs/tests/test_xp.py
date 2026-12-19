"""XP for the votes (SPEC §5.11): awards, streaks and the player_xp view."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import psycopg

from jobs.votes.xp import XP, Streaks, daily_awards, run, vote_awards

D = date(2026, 12, 1)


def days(*offsets: int) -> list[date]:
    return [D + timedelta(days=o) for o in offsets]


def _xp(awards: list[Any], kind: str) -> list[tuple[int, int]]:
    """(day offset, xp) of one kind of award."""
    return [((a.pick_date - D).days, a.xp) for a in awards if a.kind == kind]


def test_daily_streak_grows_to_a_cap_with_milestones() -> None:
    awards, st = daily_awards("u", days(*range(10)), D + timedelta(days=10))
    # Day 3 earns 5, day 4 10... capped at 25 from day 7.
    assert _xp(awards, "daily_streak") == [
        (2, 5),
        (3, 10),
        (4, 15),
        (5, 20),
        (6, 25),
        (7, 25),
        (8, 25),
        (9, 25),
    ]
    assert _xp(awards, "milestone") == [(6, XP["milestones"]["7"])]
    assert (st.daily, st.best_daily) == (10, 10)


def test_one_missed_day_a_week_keeps_the_streak() -> None:
    # Missed day 3: frozen. Missed day 6: too soon after the last freeze, so the streak restarts.
    # Missed day 11 (8 days after day 3): frozen again.
    _, st = daily_awards("u", days(0, 1, 2, 4, 5, 7, 8, 9, 10, 12), D + timedelta(days=13))
    assert st.best_daily == 5  # days 0-5 with the freeze, then days 7-12 make 5
    assert st.daily == 5
    # Two missed days in a row always break it.
    _, st = daily_awards("u", days(0, 1, 2, 5), D + timedelta(days=6))
    assert (st.daily, st.best_daily) == (1, 3)


def test_streak_is_alive_through_yesterday_or_a_freezable_gap() -> None:
    voted = days(0, 1, 2)
    assert daily_awards("u", voted, D + timedelta(days=3))[1].daily == 3  # voted yesterday
    assert daily_awards("u", voted, D + timedelta(days=4))[1].daily == 3  # can still freeze
    assert daily_awards("u", voted, D + timedelta(days=5))[1].daily == 0  # broken


def test_vote_awards_right_contrarian_and_right_streak() -> None:
    votes = [(D + timedelta(days=i), 7, "up") for i in range(6)] + [(D, 90, "down")]
    outcomes = {
        (D + timedelta(days=i), 7): o
        for i, o in enumerate(["up", "up", "flat", "up", "up", "down"])
    }
    outcomes[(D, 90)] = "down"
    crowd = {(D, 90, "up"): 5, (D, 90, "down"): 1, (D, 7, "up"): 3}
    st = Streaks()
    awards = vote_awards("u", sorted(votes), outcomes, crowd, st)
    assert _xp(awards, "right") == [(0, 25), (0, 60), (1, 25), (3, 25), (4, 25)]
    # The 90-day call went against 5 to 1: contrarian bonus. The 1-week one went with the crowd.
    assert [(a.pick_date, a.horizon_days, a.xp) for a in awards if a.kind == "contrarian"] == [
        (D, 90, XP["contrarian"]["90"])
    ]
    # Right on days 0, 1, 3, 4 (the flat day 2 is skipped), then wrong on day 5.
    assert _xp(awards, "right_streak") == [(3, 10), (4, 20)]
    assert (st.right, st.best_right) == (0, 4)


def test_right_streak_waits_at_an_unscored_vote() -> None:
    votes = [(D + timedelta(days=i), 7, "up") for i in range(5)]
    outcomes = {(D + timedelta(days=i), 7): "up" for i in (0, 1, 3, 4)}  # day 2 not scored yet
    st = Streaks()
    awards = vote_awards("u", votes, outcomes, {}, st)
    assert len(_xp(awards, "right")) == 4 and _xp(awards, "right_streak") == []
    assert st.right == 2


def _seed(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (1, 'T1', 'Test 1', '2020-01-01')"
    )
    conn.execute(
        "INSERT INTO app_users (user_id, email) VALUES ('a', 'a@example.com'),"
        " ('b', 'b@example.com'), ('c', 'c@example.com')"
    )
    picks = days(0, 1, 2, 3)
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method)"
        " SELECT d, 1, 'random' FROM unnest(%s::date[]) d",
        (picks,),
    )
    # a votes up every day; b votes down on the first two; c only on day 0, up.
    for d in picks:
        conn.execute(
            "INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)"
            " VALUES ('a', %s, 7, 'up')",
            (d,),
        )
    for d in picks[:2]:
        conn.execute(
            "INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)"
            " VALUES ('b', %s, 7, 'down'), ('b', %s, 90, 'down')",
            (d, d),
        )
    conn.execute(
        "INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)"
        " VALUES ('c', %s, 7, 'up')",
        (D,),
    )
    conn.execute(
        "INSERT INTO pick_results (pick_date, horizon_days, security_id, outcome)"
        " VALUES (%s, 7, 1, 'up'), (%s, 7, 1, 'down')",
        (picks[0], picks[1]),
    )


def _totals(conn: psycopg.Connection[Any]) -> dict[str, int]:
    return dict(conn.execute("SELECT user_id, xp FROM player_xp ORDER BY user_id").fetchall())


def test_run_awards_once_and_the_view_adds_the_votes(conn: psycopg.Connection[Any]) -> None:
    _seed(conn)
    today = D + timedelta(days=4)
    first = run(conn, today)
    assert first.players == 3
    assert first.awarded == {"right": 3, "daily_streak": 2}
    vote = XP["vote"]
    # a: 4 votes, right on day 0, streak days 3 and 4 (5 + 10). b: 4 votes, right on day 1's
    # 1-week vote (one vote each way: no contrarian bonus). c: 1 vote, right with the crowd.
    assert _totals(conn) == {
        "a": 4 * vote + 25 + 5 + 10,
        "b": 4 * vote + 25,
        "c": vote + 25,
    }
    stats = dict(
        (r[0], r[1:])
        for r in conn.execute(
            "SELECT user_id, daily_streak, best_daily_streak, right_streak, best_right_streak,"
            " as_of FROM player_stats"
        )
    )
    # a: right on day 0, wrong on day 1, days 2 and 3 not scored yet.
    assert stats["a"] == (4, 4, 0, 1, today)
    # b last voted on day 1: two days missed by today (day 4), so the streak is broken.
    assert stats["b"] == (0, 2, 1, 1, today)
    # Nothing is awarded twice; a rebuild gives the same totals.
    assert run(conn, today).awarded == {}
    rebuilt = run(conn, today, rebuild=True)
    assert rebuilt.awarded == {"right": 3, "daily_streak": 2}
    assert _totals(conn)["a"] == 4 * vote + 40


def test_the_view_counts_the_vote_xp_of_shared_xp_json(conn: psycopg.Connection[Any]) -> None:
    _seed(conn)
    assert _totals(conn)["c"] == XP["vote"]


def test_ledger_dates_each_xp_by_when_it_was_earned(conn: psycopg.Connection[Any]) -> None:
    _seed(conn)
    conn.execute("UPDATE pick_results SET end_session = pick_date + 7 WHERE pick_date = %s", (D,))
    run(conn, D + timedelta(days=4))
    rows = conn.execute(
        "SELECT earned_on, xp FROM xp_ledger WHERE user_id = 'c' ORDER BY earned_on"
    ).fetchall()
    # c's vote on day 0 is earned that day; its right call on the deciding close, a week later.
    assert rows == [(D, XP["vote"]), (D + timedelta(days=7), XP["right"]["7"])]
    # Streak awards are earned on their day; the ledger adds up to player_xp.
    streak = conn.execute(
        "SELECT earned_on FROM xp_ledger l WHERE user_id = 'a' AND xp = 10 AND earned_on > %s",
        (D + timedelta(days=2),),
    ).fetchall()
    assert (D + timedelta(days=3),) in streak
    total = conn.execute(
        "SELECT (SELECT sum(xp) FROM xp_ledger WHERE user_id = 'a'),"
        " (SELECT xp FROM player_xp WHERE user_id = 'a')"
    ).fetchone()
    assert total is not None and total[0] == total[1]
