"""Session-date placement (SPEC §6.1): close boundary, daylight saving, weekends, holidays."""

from datetime import UTC, date, datetime, timedelta

import pytest

from jobs.sessions import SessionCalendar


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
