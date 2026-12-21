"""Robot players (SPEC §5.11)."""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from typing import Any

import psycopg

from jobs.bots.service import COUNT, LEAST, MOST, choices, roster, run


def test_the_roster_is_fixed_and_spread() -> None:
    bots = roster()
    assert bots == roster()  # the same every run
    assert len(bots) == COUNT == 100
    assert len({b.name for b in bots}) == COUNT
    assert all(3 <= len(b.name) <= 20 for b in bots)
    chances = [b.chance for b in bots]
    assert max(chances) == MOST == 0.95 and min(chances) == LEAST == 0.25
    assert Counter(b.style for b in bots) == {"random": 75, "up": 15, "down": 10}
    assert len({b.user_id for b in bots}) == COUNT and bots[0].user_id == "bot:001"


def test_choices_follow_each_robots_chance_and_style() -> None:
    bots = roster()
    days = [date(2027, 1, 1) + timedelta(days=i) for i in range(400)]
    regular, rare = bots[0], bots[-1]
    assert 0.9 < sum(bool(choices(regular, d)) for d in days) / len(days) <= 1
    assert 0.18 < sum(bool(choices(rare, d)) for d in days) / len(days) < 0.32
    for b in bots:
        if b.style != "random":
            assert {v for d in days[:60] for v in choices(b, d).values()} <= {b.style}
    mixed = next(b for b in bots if b.style == "random" and b.chance > 0.8)
    seen = Counter(v for d in days for v in choices(mixed, d).values())
    assert seen["up"] > 100 and seen["down"] > 100
    assert choices(mixed, days[3]) == choices(mixed, days[3])  # seeded by the day


def _pick(conn: psycopg.Connection[Any], day: date) -> None:
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (1, 'KO', 'Coca-Cola', '2020-01-01') ON CONFLICT DO NOTHING"
    )
    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 1, 'random')", (day,))


def test_run_creates_the_robots_and_votes_once_a_day(conn: psycopg.Connection[Any]) -> None:
    day = date(2027, 1, 4)
    conn.execute(
        "INSERT INTO app_users (user_id, email, nickname) VALUES ('person', 'p@example.com', %s)",
        (roster()[0].name.upper(),),  # a person already has the first robot's name
    )
    first = run(conn, day, models=False)
    assert first.created == COUNT and not first.pick and first.votes == 0
    assert first.renamed == [roster()[0].name]
    bots = conn.execute(
        "SELECT count(*), count(*) FILTER (WHERE nickname ~ ' 001$') FROM app_users WHERE is_bot"
    ).fetchone()
    assert bots == (COUNT, 1)

    _pick(conn, day)
    second = run(conn, day, models=False)
    assert second.created == 0 and second.pick
    expected = sum(len(choices(b, day)) for b in roster())
    assert second.votes == expected and 50 < second.voted < COUNT
    assert run(conn, day, models=False).votes == 0  # already voted
    n = conn.execute("SELECT count(*) FROM pick_votes WHERE user_id LIKE 'bot:%%'").fetchone()
    assert n == (expected,)

    # A suspended robot stops voting.
    conn.execute("UPDATE app_users SET suspended_at = now() WHERE user_id = 'bot:001'")
    _pick(conn, day + timedelta(days=1))
    run(conn, day + timedelta(days=1), models=False)
    assert conn.execute(
        "SELECT count(*) FROM pick_votes WHERE user_id = 'bot:001' AND pick_date = %s",
        (day + timedelta(days=1),),
    ).fetchone() == (0,)
