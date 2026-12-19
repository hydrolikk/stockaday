"""XP for the up-or-down votes (SPEC §5.11). Values live in shared/xp.json.

A vote is worth XP at once: the player_xp view counts it, so it needs no row here. This module
writes everything else to xp_events, one row per award, from the votes and their scores:
  right         a scored vote that was right (per horizon);
  contrarian    a right vote that went against most of the crowd on that pick and horizon;
  daily_streak  each day of a streak of days with a vote, from the third day on, growing to a cap;
  milestone     a daily streak reaching 7, 30 or 100 days;
  right_streak  each 1-week vote right in a row, from the third on, growing to a cap.
A streak of days survives one missed day a week (a "freeze"). Flat and void results neither
extend nor break a right streak; the right streak waits at a vote not scored yet, so awards
never depend on the order in which picks are scored.

Votes and scores never change, so the awards don't either: each run adds the missing rows and
keeps the rest. rebuild=True deletes them first and recomputes all (after a change of values).
"""

from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import psycopg

XP_FILE = Path(__file__).parents[2] / "shared" / "xp.json"
XP: dict[str, Any] = json.loads(XP_FILE.read_text())
FREEZE_EVERY_DAYS = 7  # one missed day allowed per this many days


def _ramp(length: int, rule: dict[str, int]) -> int:
    """A streak's bonus on day `length` (from 1): 0 before `from`, then step, 2*step... to max."""
    if length < rule["from"]:
        return 0
    return min(rule["step"] * (length - rule["from"] + 1), rule["max"])


@dataclass(frozen=True)
class Award:
    user_id: str
    kind: str
    pick_date: date
    horizon_days: int
    xp: int


@dataclass
class Streaks:
    daily: int = 0
    best_daily: int = 0
    right: int = 0
    best_right: int = 0


def daily_awards(user_id: str, days: list[date], today: date) -> tuple[list[Award], Streaks]:
    """Awards for a player's days with a vote (sorted, all before today), and their streaks."""
    awards: list[Award] = []
    st = Streaks()
    length = 0
    last: date | None = None
    freeze: date | None = None
    for d in days:
        gap = (d - last).days if last else None
        if gap == 1:
            length += 1
        elif gap == 2 and (
            freeze is None or (d - timedelta(days=1) - freeze).days >= FREEZE_EVERY_DAYS
        ):
            freeze = d - timedelta(days=1)
            length += 1
        else:
            length = 1
        last = d
        st.best_daily = max(st.best_daily, length)
        bonus = _ramp(length, XP["daily_streak"])
        if bonus:
            awards.append(Award(user_id, "daily_streak", d, 0, bonus))
        milestone = XP["milestones"].get(str(length))
        if milestone:
            awards.append(Award(user_id, "milestone", d, 0, milestone))
    if last is not None:
        missed = today - timedelta(days=1)  # yesterday had no vote if last is before it
        alive = last == missed or (
            last == today - timedelta(days=2)
            and (freeze is None or (missed - freeze).days >= FREEZE_EVERY_DAYS)
        )
        st.daily = length if alive else 0
    return awards, st


def vote_awards(
    user_id: str,
    votes: list[tuple[date, int, str]],
    outcomes: dict[tuple[date, int], str],
    crowd: dict[tuple[date, int, str], int],
    st: Streaks,
) -> list[Award]:
    """Awards for a player's votes (pick_date, horizon, direction), sorted by pick date."""
    awards: list[Award] = []
    run, blocked = 0, False
    for pick_date, days, direction in votes:
        result = outcomes.get((pick_date, days))
        right = result == direction
        if right:
            awards.append(Award(user_id, "right", pick_date, days, XP["right"][str(days)]))
            other = "down" if direction == "up" else "up"
            if crowd.get((pick_date, days, other), 0) > crowd.get((pick_date, days, direction), 0):
                awards.append(
                    Award(user_id, "contrarian", pick_date, days, XP["contrarian"][str(days)])
                )
        if days != 7 or blocked:
            continue
        if result is None:
            blocked = True  # later 1-week votes wait for this one's score
        elif right:
            run += 1
            st.best_right = max(st.best_right, run)
            bonus = _ramp(run, XP["right_streak"])
            if bonus:
                awards.append(Award(user_id, "right_streak", pick_date, 7, bonus))
        elif result in ("up", "down"):
            run = 0
    st.right = run
    return awards


@dataclass
class XpResult:
    awarded: dict[str, int] = field(default_factory=dict)  # kind -> new rows
    players: int = 0

    def stats(self) -> dict[str, Any]:
        return {"awarded": self.awarded, "players": self.players}


def run(conn: psycopg.Connection[Any], today: date, rebuild: bool = False) -> XpResult:
    if rebuild:
        conn.execute("DELETE FROM xp_events")
    votes = conn.execute(
        "SELECT user_id, pick_date, horizon_days, direction FROM pick_votes"
        " WHERE pick_date < %s ORDER BY user_id, pick_date, horizon_days",
        (today,),
    ).fetchall()
    outcomes = {
        (r[0], r[1]): r[2]
        for r in conn.execute("SELECT pick_date, horizon_days, outcome FROM pick_results")
    }
    crowd = {
        (r[0], r[1], r[2]): r[3]
        for r in conn.execute(
            "SELECT pick_date, horizon_days, direction, count(*) FROM pick_votes"
            " GROUP BY pick_date, horizon_days, direction"
        )
    }
    by_user: dict[str, list[tuple[date, int, str]]] = defaultdict(list)
    for user_id, pick_date, days, direction in votes:
        by_user[user_id].append((pick_date, days, direction))

    awards: list[Award] = []
    stats: list[tuple[str, Streaks]] = []
    for user_id, mine in by_user.items():
        day_awards, st = daily_awards(user_id, sorted({v[0] for v in mine}), today)
        awards += day_awards + vote_awards(user_id, mine, outcomes, crowd, st)
        stats.append((user_id, st))

    before = dict(conn.execute("SELECT kind, count(*) FROM xp_events GROUP BY kind").fetchall())
    with conn.cursor() as cur:
        if awards:
            cur.executemany(
                "INSERT INTO xp_events (user_id, kind, pick_date, horizon_days, xp)"
                " VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                [(a.user_id, a.kind, a.pick_date, a.horizon_days, a.xp) for a in awards],
            )
        if stats:
            cur.executemany(
                "INSERT INTO player_stats (user_id, daily_streak, best_daily_streak, right_streak,"
                " best_right_streak, as_of) VALUES (%s, %s, %s, %s, %s, %s)"
                " ON CONFLICT (user_id) DO UPDATE SET daily_streak = excluded.daily_streak,"
                " best_daily_streak = excluded.best_daily_streak,"
                " right_streak = excluded.right_streak,"
                " best_right_streak = excluded.best_right_streak,"
                " as_of = excluded.as_of, updated_at = now()",
                [(u, s.daily, s.best_daily, s.right, s.best_right, today) for u, s in stats],
            )
    after = dict(conn.execute("SELECT kind, count(*) FROM xp_events GROUP BY kind").fetchall())
    result = XpResult(players=len(stats))
    for kind, n in after.items():
        if n - before.get(kind, 0):
            result.awarded[kind] = n - before.get(kind, 0)
    return result
