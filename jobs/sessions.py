"""Placing timestamped events on trading sessions (SPEC §6.1).

An event at time τ (converted to New York time) goes on τ's date if that date is a session
and τ is before the 16:00 close; otherwise on the next session. Sessions are the dates in
benchmark_prices. Outside the stored range (before the first or after the latest stored
session) weekdays stand in; events placed after the latest session are provisional and are
placed again once that session's prices are stored.
"""

from __future__ import annotations

import bisect
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import psycopg

NEW_YORK = ZoneInfo("America/New_York")
MARKET_CLOSE = time(16, 0)
BENCHMARK = "^GSPC"


def _next_weekday(d: date) -> date:
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


class SessionCalendar:
    def __init__(self, sessions: Iterable[date]) -> None:
        self.sessions = sorted(set(sessions))
        self._set = set(self.sessions)

    @property
    def latest(self) -> date | None:
        return self.sessions[-1] if self.sessions else None

    def _stored(self, d: date) -> bool:
        return bool(self.sessions) and self.sessions[0] <= d <= self.sessions[-1]

    def is_session(self, d: date) -> bool:
        return d in self._set if self._stored(d) else d.weekday() < 5

    def next_after(self, d: date) -> date:
        """The first session strictly after d."""
        if self.sessions and self.sessions[0] <= d < self.sessions[-1]:
            return self.sessions[bisect.bisect_right(self.sessions, d)]
        nxt = _next_weekday(d)
        if self.sessions and d < self.sessions[0] <= nxt:
            return self.sessions[0]
        return nxt

    def last_before(self, d: date) -> date:
        """The last session strictly before d."""
        if self.sessions and self.sessions[0] < d <= self.sessions[-1] + timedelta(days=1):
            return self.sessions[bisect.bisect_left(self.sessions, d) - 1]
        prev = d - timedelta(days=1)
        while prev.weekday() >= 5:
            prev -= timedelta(days=1)
        return prev

    def place(self, ts: datetime) -> date:
        if ts.tzinfo is None:
            raise ValueError("timestamp must be time-zone aware")
        ny = ts.astimezone(NEW_YORK)
        d = ny.date()
        if ny.time() < MARKET_CLOSE and self.is_session(d):
            return d
        return self.next_after(d)


def load_calendar(conn: psycopg.Connection[Any]) -> SessionCalendar:
    rows = conn.execute(
        "SELECT session_date FROM benchmark_prices WHERE symbol = %s", (BENCHMARK,)
    ).fetchall()
    return SessionCalendar(r[0] for r in rows)
