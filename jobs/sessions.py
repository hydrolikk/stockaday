"""Placing timestamped events on trading sessions (SPEC §6.1).

An event at time τ (converted to New York time) goes on τ's date if that date is a session
and τ is before the 16:00 close; otherwise on the next session. Sessions are the dates in
benchmark_prices. Outside the stored range (before the first or after the latest stored
session) weekdays stand in; events placed after the latest session are provisional and are
placed again once that session's prices are stored.

The regular NYSE calendar (weekdays less the holidays, as in web/lib/voteDates.ts) tells which
sessions should have prices, whether or not the provider has sent them yet, and when a vote's
week or 90 days are over (last_before).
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
SESSION_FINAL_AFTER = time(17, 0)  # New York time: the close, plus a margin
BENCHMARK = "^GSPC"


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """The n-th (1-based; -1: the last) `weekday` (0: Monday) of a month."""
    if n > 0:
        first = date(year, month, 1)
        return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))
    last = date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    return last - timedelta(days=(last.weekday() - weekday) % 7)


def _observed(d: date) -> date:
    """Saturday holidays are observed on Friday, Sunday ones on Monday."""
    return d + timedelta(days={5: -1, 6: 1}.get(d.weekday(), 0))


def _easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - b // 4 - g + 15) % 30
    k = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7
    m = (a + 11 * h + 22 * k) // 451
    month, day = divmod(h + k - 7 * m + 114, 31)
    return date(year, month, day + 1)


def nyse_holidays(year: int) -> set[date]:
    """The regular full-day holidays. One-off closings (a day of mourning) are not known here."""
    days = {
        _observed(date(year, 1, 1)),
        _nth_weekday(year, 1, 0, 3),  # Martin Luther King Jr. Day
        _nth_weekday(year, 2, 0, 3),  # Presidents' Day
        _easter(year) - timedelta(days=2),  # Good Friday
        _nth_weekday(year, 5, 0, -1),  # Memorial Day
        _observed(date(year, 7, 4)),
        _nth_weekday(year, 9, 0, 1),  # Labor Day
        _nth_weekday(year, 11, 3, 4),  # Thanksgiving
        _observed(date(year, 12, 25)),
    }
    if year >= 2022:
        days.add(_observed(date(year, 6, 19)))
    # New Year's Day on a Saturday is not moved back into December.
    return {d for d in days if d.year == year}


def is_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in nyse_holidays(d.year)


def previous_trading_day(d: date) -> date:
    d -= timedelta(days=1)
    while not is_trading_day(d):
        d -= timedelta(days=1)
    return d


def finished_trading_days(now: datetime, n: int) -> list[date]:
    """The last `n` sessions already over at `now`, oldest first."""
    ny = now.astimezone(NEW_YORK)
    today = ny.date()
    over = is_trading_day(today) and ny.time() >= SESSION_FINAL_AFTER
    out = [today if over else previous_trading_day(today)]
    while len(out) < n:
        out.insert(0, previous_trading_day(out[0]))
    return out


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
        """The last session strictly before d. After the latest stored session, the regular
        holidays are skipped: a week ending on one is over without waiting for the next session."""
        if self.sessions and self.sessions[0] < d <= self.sessions[-1] + timedelta(days=1):
            return self.sessions[bisect.bisect_left(self.sessions, d) - 1]
        prev = d - timedelta(days=1)
        while prev != self.latest and not is_trading_day(prev):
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
