"""Market cap, TTM EPS and P/E from SEC XBRL facts (SPEC §6.2). Pure functions.

Split adjustment:
- Shares: a count reported as of date A is multiplied by every split with A < ex_date ≤ the
  latest session.
- EPS: each value is divided by every split with ex_date after the date it was *filed*, then
  quarters are derived. Companies restate per-share figures for splits that happen before a
  report is issued, even ones after the period end, so counting from the period end (as the
  first draft of the spec said) would adjust those splits twice. Adjusting before deriving
  also keeps FY − Q1 − Q2 − Q3 on one scale when its parts were filed either side of a split.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

QUARTER_DAYS = (80, 100)
YEAR_DAYS = (350, 380)
TTM_GAP_DAYS = (60, 100)  # between consecutive quarter ends; spec: ≤ 100 (60 rejects overlaps)
STALE_AFTER_DAYS = 200
MAX_SHARES_AGE_DAYS = 400  # an older share count is not used at all
SHARES_FORMS = frozenset({"10-K", "10-Q", "10-K/A", "10-Q/A"})
REPORT_FORMS = ("10-K", "10-Q")


@dataclass(frozen=True)
class FactRow:
    concept: str
    period_start: date | None
    period_end: date
    value: float
    form: str
    filed: date
    accession_no: str


@dataclass(frozen=True)
class Quarter:
    start: date
    end: date
    value: float  # EPS: split-adjusted to the latest session
    derived: bool = False

    @property
    def eps(self) -> float:
        return self.value


@dataclass(frozen=True)
class Shares:
    value: float  # split-adjusted to the latest session
    as_of: date
    multi_class: bool


@dataclass
class Fundamentals:
    status: str  # 'ok'|'foreign_filer'|'multi_class'|'missing'|'stale'|'negative_eps'
    market_cap: float | None = None
    pe_ttm: float | None = None
    eps_ttm: float | None = None
    eps_basis: str | None = None  # 'diluted' | 'basic'
    shares: float | None = None
    shares_as_of: date | None = None
    quarters: list[Quarter] = field(default_factory=list)


def split_factor(splits: Iterable[tuple[date, float]], after: date, upto: date) -> float:
    """Product of split ratios with after < ex_date ≤ upto."""
    f = 1.0
    for ex, ratio in splits:
        if after < ex <= upto and ratio > 0:
            f *= ratio
    return f


def latest_shares(
    facts: Sequence[FactRow], splits: Sequence[tuple[date, float]], latest: date
) -> Shares | None:
    rows = [
        f
        for f in facts
        if f.concept == "shares_outstanding" and f.form in SHARES_FORMS and f.value > 0
    ]
    if not rows:
        return None
    as_of = max(f.period_end for f in rows)
    same_day = [f for f in rows if f.period_end == as_of]
    newest = max(same_day, key=lambda f: (f.filed, f.accession_no)).accession_no
    values = {f.value for f in same_day if f.accession_no == newest}
    # One count per share class: several values for the same date in the same report.
    multi = len(values) > 1
    return Shares(max(values) * split_factor(splits, as_of, latest), as_of, multi)


def _days(start: date, end: date) -> int:
    return (end - start).days


def quarterly_eps(
    facts: Sequence[FactRow], concept: str, splits: Sequence[tuple[date, float]], latest: date
) -> dict[date, Quarter]:
    """Quarter-end -> EPS for every quarter we can find or derive."""
    # Restatements: per period, the most recently filed value wins.
    periods: dict[tuple[date, date], FactRow] = {}
    for f in facts:
        if f.concept != concept or f.period_start is None:
            continue
        key = (f.period_start, f.period_end)
        if key not in periods or (f.filed, f.accession_no) > (
            periods[key].filed,
            periods[key].accession_no,
        ):
            periods[key] = f
    value = {k: f.value / split_factor(splits, f.filed, latest) for k, f in periods.items()}
    return derive_quarters(value)


def derive_quarters(value: dict[tuple[date, date], float]) -> dict[date, Quarter]:
    """Quarter-end -> value for every quarter found or derived from (start, end) -> value:
    reported 80-100-day quarters, Q4 = FY − Q1 − Q2 − Q3, and year-to-date differences."""
    quarters: dict[date, Quarter] = {}
    for (s, e), v in value.items():
        if QUARTER_DAYS[0] <= _days(s, e) <= QUARTER_DAYS[1]:
            quarters[e] = Quarter(s, e, v)

    # Q4 = FY − Q1 − Q2 − Q3.
    for (s, e), fy in value.items():
        if not YEAR_DAYS[0] <= _days(s, e) <= YEAR_DAYS[1] or e in quarters:
            continue
        inside = sorted(
            (q for q in quarters.values() if q.start >= s - timedelta(days=7) and q.end < e),
            key=lambda q: q.end,
        )
        if len(inside) == 3 and _consecutive([q.end for q in inside]):
            start = inside[-1].end + timedelta(days=1)
            quarters[e] = Quarter(start, e, fy - sum(q.value for q in inside), derived=True)

    # Year-to-date differences: FY − 9 months (the spec's fallback), 6 months − 3 months, ...
    by_start: dict[date, list[tuple[date, float]]] = defaultdict(list)
    for (s, e), v in value.items():
        by_start[s].append((e, v))
    for s, ends in by_start.items():
        ends.sort()
        for (e1, v1), (e2, v2) in zip(ends, ends[1:], strict=False):
            if (
                _days(s, e1) >= QUARTER_DAYS[0]
                and QUARTER_DAYS[0] <= _days(e1, e2) <= QUARTER_DAYS[1]
                and e2 not in quarters
            ):
                quarters[e2] = Quarter(e1 + timedelta(days=1), e2, v2 - v1, derived=True)
    return quarters


def _consecutive(ends: Sequence[date]) -> bool:
    return all(
        TTM_GAP_DAYS[0] <= _days(a, b) <= TTM_GAP_DAYS[1]
        for a, b in zip(ends, ends[1:], strict=False)
    )


def ttm(quarters: dict[date, Quarter]) -> tuple[float, list[Quarter]] | None:
    """Sum of the 4 most recent quarters, if they are consecutive."""
    recent = sorted(quarters.values(), key=lambda q: q.end, reverse=True)[:4]
    if len(recent) < 4 or not _consecutive([q.end for q in reversed(recent)]):
        return None
    return sum(q.value for q in recent), recent


def latest_report_filed(facts: Sequence[FactRow]) -> date | None:
    """Fallback when the filings table has no 10-K/10-Q for the company."""
    dates = [f.filed for f in facts if f.form in SHARES_FORMS]
    return max(dates) if dates else None


def compute(
    *,
    facts: Sequence[FactRow],
    splits: Sequence[tuple[date, float]],
    latest_session: date,
    last_close: float | None,
    is_foreign_filer: bool,
    is_multi_class: bool,
    report_filed: date | None,
) -> Fundamentals:
    """Status rules in order: foreign filer, multi-class, missing data, stale, EPS ≤ 0."""
    if is_foreign_filer:
        return Fundamentals("foreign_filer")
    shares = latest_shares(facts, splits, latest_session)
    if is_multi_class or (shares is not None and shares.multi_class):
        return Fundamentals("multi_class")
    if shares is not None and _days(shares.as_of, latest_session) > MAX_SHARES_AGE_DAYS:
        shares = None

    eps: float | None = None
    basis: str | None = None
    used: list[Quarter] = []
    for concept, name in (("eps_diluted", "diluted"), ("eps_basic", "basic")):
        found = ttm(quarterly_eps(facts, concept, splits, latest_session))
        if found is not None:
            eps, used = found
            basis = name
            break

    out = Fundamentals("ok", eps_ttm=eps, eps_basis=basis, quarters=used)
    if shares is not None:
        out.shares, out.shares_as_of = shares.value, shares.as_of
        if last_close is not None:
            out.market_cap = last_close * shares.value
    if eps is not None and eps > 0 and last_close is not None:
        out.pe_ttm = last_close / eps

    filed = report_filed or latest_report_filed(facts)
    if shares is None or eps is None:
        out.status = "missing"
    elif filed is None or _days(filed, latest_session) > STALE_AFTER_DAYS:
        out.status = "stale"
    elif eps <= 0:
        out.status = "negative_eps"
    return out
