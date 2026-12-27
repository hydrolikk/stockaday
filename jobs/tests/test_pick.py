"""The stock of the day (SPEC §4.2): hashes, eligibility, the nightly and guard runs."""

from __future__ import annotations

import json
from bisect import bisect_left
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import psycopg
import pytest

from jobs.pick import service
from jobs.pick.hashing import fallback_hash, fallback_index, pick_seed
from jobs.pick.service import NoEligibleStocks, eligible, fallback_choice, random_choice, run

VECTORS = Path(__file__).parents[2] / "shared" / "fallback_vectors.json"


def test_fallback_vectors() -> None:
    vectors = json.loads(VECTORS.read_text())["vectors"]
    assert len(vectors) >= 10
    for v in vectors:
        d = date.fromisoformat(v["date"])
        assert f"{fallback_hash(d):016x}" == v["hash"], v
        assert fallback_index(d, v["n"]) == v["index"], v


def test_hashes_differ_by_purpose_and_date() -> None:
    d = date(2026, 12, 14)
    assert pick_seed(d) != fallback_hash(d)
    assert fallback_hash(d) != fallback_hash(d + timedelta(days=1))
    with pytest.raises(ValueError):
        fallback_index(d, 0)


def test_random_choice_is_pinned() -> None:
    """Same date + same eligible list = same pick. Pinned so a numpy upgrade can't move it."""
    ids = list(range(1, 101))
    d = date(2026, 12, 15)
    assert random_choice(d, ids) == random_choice(d, ids)
    assert [random_choice(date(2026, 12, 15 + i), ids) for i in range(5)] == PINNED
    with pytest.raises(NoEligibleStocks):
        random_choice(d, [])


PINNED = [24, 53, 71, 4, 82]  # numpy 2.5.5; if an upgrade changes these, past picks still stand


# --- database tests -------------------------------------------------------------------------

SIM_START = date(2027, 1, 1)
SIM_DAYS = 400
DATA_START = SIM_START - timedelta(days=420)
DATA_END = SIM_START + timedelta(days=SIM_DAYS)
REGULAR = 400  # always eligible unless picked
NEW, SPARSE, STALE, DELISTED, ILLIQUID, LOWPRICE, MANUAL = 401, 402, 403, 404, 405, 406, 407
STALE_END = SIM_START + timedelta(days=100)
NEW_START = SIM_START - timedelta(days=100)


def _close(sid: int) -> float:
    return 1.0 if sid == LOWPRICE else 10.0  # LOWPRICE trades under the $2 floor


def _volume(sid: int) -> int:
    if sid == ILLIQUID:
        return 1_000  # ~$10k a day: too thin to pick (below the $250k median floor)
    if sid == LOWPRICE:
        return 1_000_000  # liquid, but the share price is under $2
    return 100_000  # ~$1M a day: comfortably tradeable


def weekdays(start: date, end: date) -> list[date]:
    out, d = [], start
    while d <= end:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


SESSIONS = weekdays(DATA_START, DATA_END)


def _price_dates(sid: int) -> list[date]:
    if sid == NEW:
        return [d for d in SESSIONS if d >= NEW_START]
    if sid == SPARSE:
        return SESSIONS[::3]
    if sid == STALE:
        return [d for d in SESSIONS if d <= STALE_END]
    return SESSIONS


PRICE_DATES = {sid: _price_dates(sid) for sid in range(1, MANUAL + 1)}


def seed(conn: psycopg.Connection[Any]) -> None:
    with conn.transaction():
        with conn.cursor().copy(
            "COPY securities (security_id, ticker, name, is_active, delisted_on,"
            " first_listed_seen) FROM STDIN"
        ) as cp:
            for sid in range(1, MANUAL + 1):
                gone = sid == DELISTED
                cp.write_row(
                    (
                        sid,
                        f"T{sid}",
                        f"Test {sid} Inc. Common Stock",
                        not gone,
                        DATA_START if gone else None,
                        DATA_START,
                    )
                )
        with conn.cursor().copy(
            "COPY daily_prices (security_id, session_date, open, high, low, close, volume)"
            " FROM STDIN"
        ) as cp:
            for sid in range(1, MANUAL + 1):
                c, v = _close(sid), _volume(sid)
                for d in PRICE_DATES[sid]:
                    cp.write_row((sid, d, c, c, c, c, v))
        with conn.cursor().copy(
            "COPY benchmark_prices (symbol, session_date, close) FROM STDIN"
        ) as cp:
            for d in SESSIONS:
                cp.write_row(("^GSPC", d, 4000))
    # Fresh tables have no statistics or visibility map yet; autovacuum does this live.
    conn.commit()
    conn.autocommit = True
    conn.execute("VACUUM ANALYZE")
    conn.autocommit = False


def python_eligible(d: date, picks: dict[date, int]) -> list[int]:
    """SPEC §4.2 written out again in Python, independently of the SQL function."""
    since = SESSIONS[bisect_left(SESSIONS, d) - 5]
    recent = {sid for day, sid in picks.items() if d - timedelta(days=365) <= day < d}
    out = []
    for sid, dates in PRICE_DATES.items():
        n = bisect_left(dates, d)  # sessions with a price before d
        if (
            sid != DELISTED
            and n
            and dates[n - 1] >= since
            and dates[0] <= d - timedelta(days=365)
            and n >= 252
            and _close(sid) >= 2  # price floor: skip sub-$2 (delisting-risk) names
            and _close(sid) * _volume(sid) >= 250_000  # median daily dollar-volume floor
            and sid not in recent
        ):
            out.append(sid)
    return out


def stored(conn: psycopg.Connection[Any]) -> dict[date, tuple[int, str]]:
    return {
        r[0]: (r[1], r[2])
        for r in conn.execute("SELECT pick_date, security_id, method FROM stock_of_the_day")
    }


def test_400_day_simulation(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    with conn.transaction():  # a manual row for the first day is kept as is
        conn.execute("INSERT INTO stock_of_the_day VALUES (%s, %s, 'manual')", (SIM_START, MANUAL))
    for i in range(SIM_DAYS):
        run(conn, SIM_START + timedelta(days=i))
    rows = stored(conn)
    assert len(rows) == SIM_DAYS + 1
    assert rows[SIM_START] == (MANUAL, "manual")
    assert {m for _, m in rows.values()} == {"manual", "random"}

    picks = {d: sid for d, (sid, _) in rows.items()}
    last_seen: dict[int, date] = {}
    for d in sorted(picks):
        sid = picks[d]
        assert sid not in last_seen or (d - last_seen[sid]).days > 365, (d, sid)
        last_seen[sid] = d
        if d > SIM_START:
            expected = python_eligible(d, picks)
            assert sid in expected, (d, sid)
            if d.day in (1, 15):  # the SQL function agrees with the Python rules
                assert eligible(conn, d) == expected, d
    picked = set(picks.values())
    assert not picked & {SPARSE, STALE, DELISTED, ILLIQUID, LOWPRICE}
    # The trap stocks really were tested: NEW became eligible late; STALE was early on.
    assert NEW in python_eligible(SIM_START + timedelta(days=300), {})
    assert NEW not in python_eligible(SIM_START + timedelta(days=200), {})
    assert STALE in python_eligible(SIM_START + timedelta(days=50), {})
    assert STALE not in python_eligible(SIM_START + timedelta(days=120), {})
    # The $2 and $250k/day floors (SPEC §4.2) keep thin and penny names out, even though
    # they carry the full history that would otherwise make them eligible.
    mid = SIM_START + timedelta(days=300)
    assert 1 in python_eligible(mid, {})  # a normal stock of the same vintage is eligible
    assert ILLIQUID not in python_eligible(mid, {})  # too thinly traded
    assert LOWPRICE not in python_eligible(mid, {})  # trades under $2


def test_deterministic(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    run(conn, SIM_START)
    first = stored(conn)
    with conn.transaction():
        conn.execute("DELETE FROM stock_of_the_day")
    run(conn, SIM_START)
    assert stored(conn) == first


def test_missing_today_gets_the_fallback_pick(conn: psycopg.Connection[Any]) -> None:
    """What the website shows when today's row is missing is exactly what the job stores."""
    seed(conn)
    today = SIM_START + timedelta(days=10)
    run(conn, today - timedelta(days=1))  # writes today's random row
    with conn.transaction():
        conn.execute("DELETE FROM stock_of_the_day WHERE pick_date = %s", (today,))
    shown = fallback_choice(
        today, python_eligible(today, {d: s for d, (s, _) in stored(conn).items()})
    )
    result = run(conn, today)
    assert result.today.written and result.today.method == "fallback_hash"
    assert stored(conn)[today] == (shown, "fallback_hash")
    assert result.tomorrow is not None and result.tomorrow.method == "random"
    assert result.tomorrow.security_id != shown


def test_guard_only_writes_today(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    result = run(conn, SIM_START, guard_only=True)
    assert result.tomorrow is None and result.today.method == "fallback_hash"
    assert set(stored(conn)) == {SIM_START}
    again = run(conn, SIM_START, guard_only=True)
    assert not again.today.written and again.today.security_id == result.today.security_id


def test_existing_rows_are_kept(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    with conn.transaction():
        conn.execute(
            "INSERT INTO stock_of_the_day VALUES (%s, 7, 'manual'), (%s, 8, 'manual')",
            (SIM_START, SIM_START + timedelta(days=1)),
        )
    result = run(conn, SIM_START)
    assert not result.today.written and result.tomorrow is not None
    assert not result.tomorrow.written
    assert stored(conn)[SIM_START + timedelta(days=1)] == (8, "manual")


def test_no_eligible_stock_fails(conn: psycopg.Connection[Any]) -> None:
    with pytest.raises(NoEligibleStocks):
        run(conn, SIM_START)
    assert service.existing(conn, SIM_START) is None
