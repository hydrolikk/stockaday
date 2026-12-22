"""P/E against its own history (SPEC §6.7). Pure functions.

At each month end, the price over the trailing-twelve-month EPS that investors could have
known then: the four latest quarters reported by that date. A quarter counts as known 45 days
after it ends, or 75 days for one derived from an annual report (the 10-Q and 10-K deadlines
of most large filers). EPS comes from jobs.stats.fundamentals.quarterly_eps, split-adjusted to
the latest session, like the stored split-adjusted closes. Months with a trailing EPS of zero
or less have no P/E. The trailing EPS is stored with the dates it changed, so the website can
draw the P/E of every session from the closes it already has.
"""

from __future__ import annotations

import statistics
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any

from jobs.stats.fundamentals import STALE_AFTER_DAYS, Quarter, _consecutive

REPORTED_LAG = timedelta(days=45)
DERIVED_LAG = timedelta(days=75)  # Q4 = FY − Q1 − Q2 − Q3 comes with the 10-K
MIN_MONTHS = 24


def _known(q: Quarter) -> date:
    return q.end + (DERIVED_LAG if q.derived else REPORTED_LAG)


def ttm_eps_at(quarters: Sequence[Quarter], when: date) -> float | None:
    """Trailing EPS from the four latest quarters known on `when`, if consecutive and recent."""
    known = sorted((q for q in quarters if _known(q) <= when), key=lambda q: q.end)[-4:]
    if len(known) < 4 or not _consecutive([q.end for q in known]):
        return None
    if (when - known[-1].end).days > STALE_AFTER_DAYS:
        return None
    # Rounded: quarters that cancel out would otherwise leave 1e-17 and a P/E in the billions.
    return round(sum(q.value for q in known), 4)


def eps_steps(quarters: Sequence[Quarter], start: date, end: date) -> list[list[Any]]:
    """The trailing EPS from `start` to `end` as [first day, EPS or None], one per change."""
    days = {start}
    for q in quarters:
        days |= {_known(q), q.end + timedelta(days=STALE_AFTER_DAYS + 1)}
    out: list[list[Any]] = []
    for d in sorted(d for d in days if start <= d <= end):
        eps = ttm_eps_at(quarters, d)
        if not out or out[-1][1] != eps:
            out.append([d.isoformat(), eps])
    return out


def _quantile(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    k = (len(xs) - 1) * p
    lo = int(k)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def pe_history(
    quarters: dict[date, Quarter],
    month_closes: Sequence[tuple[date, float]],
    latest: tuple[date, float],
    basis: str,
) -> dict[str, Any]:
    """Monthly P/E points, their median and 10th-90th percentile band, and where today's P/E
    stands among them (the share of months with a lower P/E)."""
    qs = list(quarters.values())
    points: list[list[Any]] = []
    for d, close in month_closes:
        if d >= latest[0]:
            continue
        eps = ttm_eps_at(qs, d)
        points.append([d.isoformat(), round(close / eps, 2) if eps and eps > 0 else None])
    history = [p for _, p in points if p is not None]
    eps_now = ttm_eps_at(qs, latest[0])
    out: dict[str, Any] = {
        "basis": basis,
        "months": len(points),
        "negative_months": sum(1 for _, p in points if p is None),
        "points": points,
        "eps": eps_steps(qs, month_closes[0][0], latest[0]),
    }
    if len(history) < MIN_MONTHS:
        return {"status": "insufficient", "min_months": MIN_MONTHS, **out}
    out.update(
        start=points[0][0],
        median=round(statistics.median(history), 2),
        p10=round(_quantile(history, 0.1), 2),
        p90=round(_quantile(history, 0.9), 2),
        low=min(history),
        high=max(history),
    )
    if eps_now is None or eps_now <= 0:
        return {"status": "negative_eps" if eps_now is not None else "stale", **out}
    now = latest[1] / eps_now
    below = sum(p < now for p in history) + 0.5 * sum(p == now for p in history)
    return {
        "status": "ok",
        "now": round(now, 2),
        "eps_ttm": round(eps_now, 4),
        "percentile": round(100.0 * below / len(history), 1),
        **out,
    }
