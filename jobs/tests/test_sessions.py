"""Session-date placement (SPEC §6.1): close boundary, daylight saving, weekends, holidays."""

from datetime import UTC, date, datetime, timedelta

import pytest

from jobs.sessions import (
    SessionCalendar,
    finished_trading_days,
    is_trading_day,
    nyse_holidays,
)


def weekdays(start: date, end: date, holidays: set[date] = frozenset()) -> list[date]:  # type: ignore[assignment]
    out, d = [], start
    while d <= end:
        if d.weekday() < 5 and d not in holidays:
            out.append(d)
        d += timedelta(days=1)
    return out


THANKSGIVING, CHRISTMAS = date(2026, 11, 26), date(2026, 12, 25)
CAL = SessionCalendar(
    weekdays(date(2026, 2, 2), date(2026, 12, 11), {THANKSGIVING, CHRISTMAS, date(2026, 4, 3)})
)


def utc(y: int, mo: int, d: int, h: int = 0, mi: int = 0, s: int = 0) -> datetime:
    return datetime(y, mo, d, h, mi, s, tzinfo=UTC)


@pytest.mark.parametrize(
    ("ts", "expected"),
    [
        # Winter (EST = UTC-5): 15:59:59 stays, 16:00:00 moves to the next session.
        (utc(2026, 3, 6, 20, 59, 59), date(2026, 3, 6)),
        (utc(2026, 3, 6, 21, 0, 0), date(2026, 3, 9)),  # Friday close -> Monday
        # Summer (EDT = UTC-4, from 8 Mar 2026): the same UTC hour is now after the close.
        (utc(2026, 3, 9, 19, 59, 59), date(2026, 3, 9)),
        (utc(2026, 3, 9, 20, 0, 0), date(2026, 3, 10)),
        (utc(2026, 3, 9, 20, 30), date(2026, 3, 10)),  # 16:30 EDT, though 15:30 in EST
        # Before the open counts for that day (KO releases earnings at ~06:58 ET).
        (utc(2026, 10, 27, 10, 58, 13), date(2026, 10, 27)),
        # Late evening ET is still the previous calendar day in New York.
        (utc(2026, 10, 28, 2, 30), date(2026, 10, 28)),  # 22:30 ET on 27 Oct -> next session
        # Weekend -> Monday.
        (utc(2026, 3, 7, 15, 0), date(2026, 3, 9)),
        (utc(2026, 3, 8, 23, 0), date(2026, 3, 9)),
        # Holidays: Good Friday and Thanksgiving are not sessions.
        (utc(2026, 4, 2, 21, 30), date(2026, 4, 6)),  # Thursday after close, skip Good Friday
        (utc(2026, 4, 3, 14, 0), date(2026, 4, 6)),
        (utc(2026, 11, 26, 15, 0), date(2026, 11, 27)),
        # Daylight saving ends 1 Nov 2026: 20:30 UTC on 2 Nov is 15:30 EST.
        (utc(2026, 11, 2, 20, 30), date(2026, 11, 2)),
    ],
)
def test_placement(ts: datetime, expected: date) -> None:
    assert CAL.place(ts) == expected


def test_after_the_latest_stored_session_uses_weekdays() -> None:
    assert CAL.latest == date(2026, 12, 11)
    assert CAL.place(utc(2026, 12, 11, 22, 0)) == date(2026, 12, 14)  # provisional Monday
    assert CAL.place(utc(2026, 12, 15, 15, 0)) == date(2026, 12, 15)
    # Christmas is not known yet, so it is a provisional session until prices arrive.
    assert CAL.place(utc(2026, 12, 24, 22, 0)) == CHRISTMAS


def test_before_the_first_stored_session_uses_weekdays() -> None:
    assert CAL.place(utc(2016, 1, 1, 15, 0)) == date(2016, 1, 1)  # a Friday (and a holiday)
    assert CAL.place(utc(2026, 1, 30, 22, 0)) == date(2026, 2, 2)  # into the stored range


def test_empty_calendar() -> None:
    cal = SessionCalendar([])
    assert cal.latest is None
    assert cal.place(utc(2026, 12, 12, 12, 0)) == date(2026, 12, 14)


def test_naive_timestamps_are_rejected() -> None:
    with pytest.raises(ValueError):
        CAL.place(datetime(2026, 3, 6, 12, 0))


def test_nyse_holidays() -> None:
    """The same days as web/tests/votes.test.ts."""
    assert sorted(map(str, nyse_holidays(2026))) == [
        "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
        "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    ]  # fmt: skip
    assert sorted(map(str, nyse_holidays(2027))) == [
        "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
        "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    ]  # fmt: skip
    # 1 January 2028 is a Saturday: not moved back into December.
    assert is_trading_day(date(2027, 12, 31)) and date(2028, 1, 1) not in nyse_holidays(2028)


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        (utc(2026, 12, 23, 1, 30), date(2026, 12, 22)),  # the night after Tuesday's session
        (utc(2026, 12, 23, 15, 0), date(2026, 12, 22)),  # Wednesday morning: not over yet
        (utc(2026, 12, 23, 22, 30), date(2026, 12, 23)),  # 17:30 in New York
        (utc(2026, 12, 26, 2, 0), date(2026, 12, 24)),  # Christmas was closed
        (utc(2026, 12, 28, 2, 0), date(2026, 12, 24)),  # so was the weekend
    ],
)
def test_last_finished_trading_day(now: datetime, expected: date) -> None:
    assert finished_trading_days(now, 1) == [expected]


def test_finished_trading_days_are_oldest_first() -> None:
    assert finished_trading_days(utc(2026, 12, 29, 2, 0), 3) == [
        date(2026, 12, 23),
        date(2026, 12, 24),
        date(2026, 12, 28),
    ]
