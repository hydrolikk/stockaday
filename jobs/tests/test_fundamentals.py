"""Shares, TTM EPS, market cap, P/E and status rules (SPEC §6.2), on hand-computed data."""

import json
from datetime import date, timedelta
from typing import Any

import pytest

from jobs.sec.parse import parse_companyfacts
from jobs.stats.fundamentals import (
    FactRow,
    Fundamentals,
    compute,
    latest_shares,
    quarterly_eps,
    split_factor,
    ttm,
)
from jobs.tests.conftest import FIXTURES

LATEST = date(2026, 12, 11)
D = date.fromisoformat


def eps(start: str, end: str, value: float, filed: str, concept: str = "eps_diluted",
        accn: str | None = None, form: str = "10-Q") -> FactRow:  # fmt: skip
    return FactRow(concept, D(start), D(end), value, form, D(filed), accn or f"a-{end}-{filed}")


def shares(as_of: str, value: float, filed: str, accn: str | None = None,
           form: str = "10-Q") -> FactRow:  # fmt: skip
    return FactRow(
        "shares_outstanding", None, D(as_of), value, form, D(filed), accn or f"s-{as_of}"
    )


# A calendar-year company: three 10-Q quarters and the FY from the 10-K, two years running.
YEAR = [
    eps("2025-01-01", "2025-03-31", 1.00, "2025-05-01"),
    eps("2025-04-01", "2025-06-30", 1.10, "2025-08-01"),
    eps("2025-07-01", "2025-09-30", 1.20, "2025-11-01"),
    eps("2025-01-01", "2025-12-31", 4.60, "2026-02-20", form="10-K"),
    eps("2026-01-01", "2026-03-31", 1.30, "2026-05-01"),
    eps("2026-04-01", "2026-06-30", 1.40, "2026-08-01"),
    eps("2026-07-01", "2026-09-30", 1.50, "2026-11-01"),
]


def compute_ok(
    facts: list[FactRow],
    *,
    is_foreign_filer: bool = False,
    is_multi_class: bool = False,
    report_filed: date = date(2026, 11, 1),
) -> Fundamentals:
    return compute(
        facts=facts, splits=[], latest_session=LATEST, last_close=100.0,
        is_foreign_filer=is_foreign_filer, is_multi_class=is_multi_class,
        report_filed=report_filed,
    )  # fmt: skip


def test_q4_from_fy_minus_three_quarters() -> None:
    q = quarterly_eps(YEAR, "eps_diluted", [], LATEST)
    q4 = q[D("2025-12-31")]
    assert q4.derived and q4.start == D("2025-10-01")
    assert q4.eps == pytest.approx(4.60 - 1.00 - 1.10 - 1.20)  # 1.30
    total, used = ttm(q) or (None, [])
    assert [u.end for u in used] == [
        D("2026-09-30"),
        D("2026-06-30"),
        D("2026-03-31"),
        D("2025-12-31"),
    ]
    assert total == pytest.approx(1.50 + 1.40 + 1.30 + 1.30)


def test_q4_from_fy_minus_nine_months() -> None:
    # Only year-to-date figures for Q2/Q3 (no 3-month values).
    facts = [
        eps("2025-01-01", "2025-03-31", 1.00, "2025-05-01"),
        eps("2025-01-01", "2025-06-30", 2.10, "2025-08-01"),
        eps("2025-01-01", "2025-09-30", 3.30, "2025-11-01"),
        eps("2025-01-01", "2025-12-31", 4.60, "2026-02-20", form="10-K"),
    ]
    q = quarterly_eps(facts, "eps_diluted", [], LATEST)
    assert {e: round(x.eps, 9) for e, x in q.items()} == {
        D("2025-03-31"): 1.00, D("2025-06-30"): 1.10, D("2025-09-30"): 1.20,
        D("2025-12-31"): 1.30,
    }  # fmt: skip


def test_restatement_most_recently_filed_wins() -> None:
    restated = eps("2026-07-01", "2026-09-30", 1.45, "2026-12-01", form="10-Q/A", accn="z")
    q = quarterly_eps([*YEAR, restated], "eps_diluted", [], LATEST)
    assert q[D("2026-09-30")].eps == 1.45
    older = eps("2026-07-01", "2026-09-30", 9.99, "2026-10-15", accn="y")
    assert quarterly_eps([*YEAR, older], "eps_diluted", [], LATEST)[D("2026-09-30")].eps == 1.50


def test_eps_split_adjustment_counts_from_the_filing_date() -> None:
    # 2-for-1 split with ex-date 15 Oct 2026: after the Q3 period end (30 Sep) but before
    # the Q3 10-Q was filed (1 Nov), so that 10-Q is already restated.
    split = [(D("2026-10-15"), 2.0)]
    q = quarterly_eps(YEAR, "eps_diluted", split, LATEST)
    assert q[D("2026-09-30")].eps == 1.50  # filed after the split: as reported
    assert q[D("2026-06-30")].eps == pytest.approx(0.70)  # filed before: halved
    # FY (filed before the split) and its quarters are adjusted before Q4 is derived.
    assert q[D("2025-12-31")].eps == pytest.approx(0.65)


def test_split_factor_window() -> None:
    splits = [(D("2020-01-02"), 4.0), (D("2026-06-01"), 2.0), (D("2027-01-01"), 3.0)]
    assert split_factor(splits, D("2026-06-01"), LATEST) == 1.0  # on the date itself: excluded
    assert split_factor(splits, D("2026-05-31"), LATEST) == 2.0
    assert split_factor(splits, D("2019-01-01"), LATEST) == 8.0  # later than latest: ignored


def test_shares_latest_and_split_adjusted() -> None:
    facts = [shares("2026-04-25", 1000.0, "2026-05-01"), shares("2026-10-25", 1010.0, "2026-11-01")]
    s = latest_shares(facts, [(D("2026-11-20"), 3.0), (D("2026-10-25"), 2.0)], LATEST)
    assert s is not None and (s.value, s.as_of, s.multi_class) == (3030.0, D("2026-10-25"), False)


def test_shares_one_value_per_class_is_multi_class() -> None:
    facts = [
        shares("2026-10-25", 600.0, "2026-11-01", accn="x"),
        shares("2026-10-25", 400.0, "2026-11-01", accn="x"),
    ]
    s = latest_shares(facts, [], LATEST)
    assert s is not None and s.multi_class
    # The same value repeated in a later report is not multi-class.
    same = [shares("2026-10-25", 600.0, "2026-11-01", accn="x"),
            shares("2026-10-25", 600.0, "2026-11-20", accn="y", form="10-Q/A")]  # fmt: skip
    s2 = latest_shares(same, [], LATEST)
    assert s2 is not None and not s2.multi_class
    # Zero counts (seen in BRK's data) and 20-F cover pages are ignored.
    assert latest_shares([shares("2026-10-25", 0.0, "2026-11-01")], [], LATEST) is None
    assert latest_shares([shares("2026-10-25", 5.0, "2026-11-01", form="20-F")], [], LATEST) is None


def test_gap_in_quarters_is_missing() -> None:
    gappy = [f for f in YEAR if f.period_end != D("2026-06-30")]
    q = quarterly_eps(gappy, "eps_diluted", [], LATEST)
    assert ttm(q) is None
    out = compute_ok([*gappy, shares("2026-10-25", 1000.0, "2026-11-01")])
    assert out.status == "missing" and out.pe_ttm is None
    assert out.market_cap == 100_000.0  # shares still known


def test_basic_eps_fallback() -> None:
    basic = [
        FactRow("eps_basic", f.period_start, f.period_end, f.value, f.form, f.filed, f.accession_no)
        for f in YEAR
    ]
    out = compute_ok([*basic, shares("2026-10-25", 1000.0, "2026-11-01")])
    assert out.status == "ok" and out.eps_basis == "basic"


def test_ok_market_cap_and_pe() -> None:
    out = compute_ok([*YEAR, shares("2026-10-25", 1_000_000.0, "2026-11-01")])
    assert out.status == "ok"
    assert out.market_cap == 100_000_000.0
    assert out.eps_ttm == pytest.approx(5.5)
    assert out.pe_ttm == pytest.approx(100 / 5.5)
    assert out.eps_basis == "diluted"


@pytest.mark.parametrize(
    ("kw", "status"),
    [
        ({"is_foreign_filer": True}, "foreign_filer"),
        ({"is_multi_class": True}, "multi_class"),
        ({"is_foreign_filer": True, "is_multi_class": True}, "foreign_filer"),  # rule order
        ({"report_filed": D("2026-05-24")}, "stale"),  # 201 days before 11 Dec
        ({"report_filed": D("2026-05-25")}, "ok"),  # 200 days: not yet stale
    ],
)
def test_status_rules(kw: dict[str, Any], status: str) -> None:
    out = compute_ok([*YEAR, shares("2026-10-25", 1000.0, "2026-11-01")], **kw)
    assert out.status == status
    if status in ("foreign_filer", "multi_class"):
        assert out.market_cap is None and out.pe_ttm is None
    if status == "stale":
        assert out.market_cap is not None and out.pe_ttm is not None


def test_negative_eps_is_not_meaningful() -> None:
    losses = [
        FactRow(f.concept, f.period_start, f.period_end, -f.value, f.form, f.filed, f.accession_no)
        for f in YEAR
    ]
    out = compute_ok([*losses, shares("2026-10-25", 1000.0, "2026-11-01")])
    assert out.status == "negative_eps"
    assert out.eps_ttm == pytest.approx(-5.5) and out.pe_ttm is None
    assert out.market_cap == 100_000.0


def test_very_old_share_count_is_not_used() -> None:
    out = compute_ok([*YEAR, shares("2025-10-25", 1000.0, "2025-11-01")])
    assert out.status == "missing" and out.market_cap is None


def test_ko_fixture_hand_computed() -> None:
    """KO from the recorded companyfacts: Q4 2025 = FY 3.04 − (0.77 + 0.88 + 0.86) = 0.53;
    TTM = 0.53 + 0.91 + 1.03 + 0.93 = 3.40; shares 4,301,902,335 as of 26 Oct 2026."""
    payload = json.loads((FIXTURES / "sec" / "companyfacts_ko.json").read_text())
    facts = [
        FactRow(f.concept, f.period_start, f.period_end, f.value, f.form, f.filed, f.accession_no)
        for f in parse_companyfacts(payload, since=LATEST - timedelta(days=6 * 365))
    ]
    out = compute(
        facts=facts, splits=[], latest_session=LATEST, last_close=70.0,
        is_foreign_filer=False, is_multi_class=False, report_filed=D("2026-10-28"),
    )  # fmt: skip
    assert out.status == "ok" and out.eps_basis == "diluted"
    assert [round(q.eps, 9) for q in out.quarters] == [0.93, 1.03, 0.91, 0.53]
    assert out.quarters[-1].derived and out.quarters[-1].end == D("2025-12-31")
    assert out.eps_ttm == pytest.approx(3.40, abs=1e-9)
    assert out.shares == 4_301_902_335 and out.shares_as_of == D("2026-10-26")
    assert out.market_cap == pytest.approx(70.0 * 4_301_902_335)
    assert out.pe_ttm == pytest.approx(70.0 / 3.40)
