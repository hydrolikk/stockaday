"""Scores the up-or-down votes on each stock of the day (SPEC §5.11).

A pick on UTC date D is scored on its stock's split-adjusted closes:
  start: the last session before D (the latest close when voting opens at 00:00 UTC);
  end:   the last session on or before start + 7 days (one week of trading).
The outcome is 'up' or 'down', or 'flat' when the two closes are equal. A pick is scored once
the calendar (^GSPC) holds its end session and the stock has a close after start; while the
stock waits for a full re-download (a new split) it is not scored, so both closes are on the
same scale. A pick still missing prices VOID_AFTER_DAYS after its end session is 'void'.
Flat and void picks count for nobody. Results, once written, are never changed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import psycopg

from jobs.sessions import SessionCalendar, load_calendar

VOID_AFTER_DAYS = 30


@dataclass(frozen=True)
class Window:
    start: date
    end: date


def window(cal: SessionCalendar, pick_date: date) -> Window:
    start = cal.last_before(pick_date)
    return Window(start, cal.last_before(start + timedelta(days=8)))


def outcome(start_close: float, end_close: float) -> str:
    if end_close > start_close:
        return "up"
    if end_close < start_close:
        return "down"
    return "flat"


@dataclass
class VotesResult:
    scored: dict[str, int] = field(default_factory=dict)  # outcome -> picks
    pending: int = 0

    def stats(self) -> dict[str, Any]:
        return {"scored": self.scored, "pending": self.pending}


def _close(
    conn: psycopg.Connection[Any], sid: int, after: date | None, upto: date
) -> tuple[date, float] | None:
    """The stock's last close on or before upto (and after `after`, if given)."""
    row = conn.execute(
        "SELECT session_date, close FROM daily_prices WHERE security_id = %s"
        " AND session_date <= %s AND (%s::date IS NULL OR session_date > %s)"
        " ORDER BY session_date DESC LIMIT 1",
        (sid, upto, after, after),
    ).fetchone()
    return (row[0], float(row[1])) if row else None


def run(conn: psycopg.Connection[Any], today: date) -> VotesResult:
    cal = load_calendar(conn)
    result = VotesResult()
    picks = conn.execute(
        "SELECT p.pick_date, p.security_id, coalesce(f.needs_full_refetch, false)"
        " FROM stock_of_the_day p"
        " LEFT JOIN pick_results r USING (pick_date)"
        " LEFT JOIN price_fetch_status f ON f.security_id = p.security_id"
        " WHERE r.pick_date IS NULL AND p.pick_date <= %s ORDER BY p.pick_date",
        (today,),
    ).fetchall()
    for pick_date, sid, refetching in picks:
        w = window(cal, pick_date)
        if cal.latest is None or w.end > cal.latest:
            result.pending += 1
            continue
        start = _close(conn, sid, None, w.start)
        end = _close(conn, sid, w.start, w.end)
        row: tuple[date | None, float | None, date | None, float | None, str]
        if start and end and not refetching:
            row = (start[0], start[1], end[0], end[1], outcome(start[1], end[1]))
        elif today > w.end + timedelta(days=VOID_AFTER_DAYS):
            row = (start[0] if start else None, start[1] if start else None, None, None, "void")
        else:
            result.pending += 1
            continue
        conn.execute(
            "INSERT INTO pick_results (pick_date, security_id, start_session, start_close,"
            " end_session, end_close, outcome) VALUES (%s, %s, %s, %s, %s, %s, %s)"
            " ON CONFLICT (pick_date) DO NOTHING",
            (pick_date, sid, *row),
        )
        result.scored[row[4]] = result.scored.get(row[4], 0) + 1
    return result
