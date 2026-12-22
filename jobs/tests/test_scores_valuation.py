"""P/E against its own history (jobs/scores/valuation.py)."""

from __future__ import annotations

from datetime import date, timedelta
from itertools import pairwise

import pytest

from jobs.scores import valuation as va
from jobs.stats.fundamentals import Quarter


def quarters(values: list[float], first_year: int = 2020) -> dict[date, Quarter]:
    ends = [date(first_year + k // 4, (3, 6, 9, 12)[k % 4], (31, 30, 30, 31)[k % 4])
            for k in range(len(values))]  # fmt: skip
    return {e: Quarter(e - timedelta(days=90), e, v) for e, v in zip(ends, values, strict=True)}


def month_ends(start: date, n: int) -> list[date]:
    out = []
    y, m = start.year, start.month
    for _ in range(n):
        nxt = date(y + (m == 12), m % 12 + 1, 1)
        out.append(nxt - timedelta(days=1))
        y, m = nxt.year, nxt.month
    return out


def test_point_in_time_eps() -> None:
    qs = list(quarters([1.0] * 8).values())
    # Four quarters ending 2020-12-31 are known 45 days later, not before.
    assert va.ttm_eps_at(qs, date(2021, 2, 13)) is None
    assert va.ttm_eps_at(qs, date(2021, 2, 14)) == 4.0
    # Long after the last quarter: stale.
    assert va.ttm_eps_at(qs, date(2023, 6, 30)) is None


def test_history_percentile_and_band() -> None:
    qs = quarters([1.0] * 24)  # 2020 Q1 .. 2025 Q4, EPS 4 a year
    days = month_ends(date(2021, 3, 1), 48)  # 2021-03 .. 2025-02
    closes = [(d, 40.0 + i) for i, d in enumerate(days)]  # P/E 10 .. 21.75
    h = va.pe_history(qs, closes, (date(2025, 3, 5), 60.0), "diluted")
    assert h["status"] == "ok" and h["basis"] == "diluted"
    assert h["months"] == 48 and h["negative_months"] == 0
    assert h["now"] == 15.0 and h["eps_ttm"] == 4.0
    assert h["percentile"] == pytest.approx(100 * 20.5 / 48, abs=0.1)  # 20 lower, one equal
    assert h["low"] == 10.0 and h["high"] == 21.75 and h["median"] == 15.88  # rounded to cents
    assert h["p10"] < h["median"] < h["p90"]


def test_eps_steps_give_the_same_pe_as_the_months() -> None:
    qs = quarters([1.0] * 8 + [1.5] * 8 + [-3.0] * 2 + [2.0] * 6)
    days = month_ends(date(2021, 3, 1), 56)
    closes = [(d, 40.0 + i) for i, d in enumerate(days)]
    h = va.pe_history(qs, closes, (date(2025, 11, 5), 60.0), "diluted")
    steps = [(date.fromisoformat(d), eps) for d, eps in h["eps"]]
    assert steps[0][0] == days[0] and all(a[1] != b[1] for a, b in pairwise(steps))
    assert any(eps is not None and eps < 0 for _, eps in steps)
    for (d, close), (_, pe) in zip(closes, h["points"], strict=True):
        eps = [e for since, e in steps if since <= d][-1]
        assert (round(close / eps, 2) if eps and eps > 0 else None) == pe
    # Known 45 days after the quarter ends; stale 200 days after the last one.
    assert [str(date(2022, 3, 31) + timedelta(days=45)), 4.5] in h["eps"]
    late = va.eps_steps(list(quarters([1.0] * 4).values()), date(2021, 3, 1), date(2022, 1, 1))
    assert late == [["2021-03-01", 4.0], ["2021-07-20", None]]


def test_quarters_that_cancel_out_have_no_pe() -> None:
    # 0.1 + 0.2 - 0.3 + 0 leaves 5.6e-17 in floating point: a P/E of 10^18.
    qs = quarters([0.1, 0.2, -0.3, 0.0])
    assert va.ttm_eps_at(list(qs.values()), date(2021, 3, 1)) == 0
    h = va.pe_history(qs, [(date(2021, 2, 26), 40.0)], (date(2021, 3, 1), 40.0), "diluted")
    assert h["points"] == [["2021-02-26", None]]


def test_losses_and_short_history() -> None:
    qs = quarters([-1.0] * 4 + [1.0] * 20)
    days = month_ends(date(2021, 1, 1), 30)
    h = va.pe_history(qs, [(d, 40.0) for d in days], (date(2023, 9, 1), 40.0), "basic")
    assert h["negative_months"] > 0 and h["points"][0][1] is None
    assert h["status"] == "insufficient"
    h = va.pe_history(
        quarters([1.0] * 20 + [-3.0] * 4),
        [(d, 40.0) for d in month_ends(date(2021, 3, 1), 40)],
        (date(2026, 3, 1), 40.0),
        "diluted",
    )
    assert h["status"] == "negative_eps" and "now" not in h and h["median"] == 10.0
