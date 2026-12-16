"""The ratios card and sector medians (SPEC §6.4)."""

from __future__ import annotations

import json
from datetime import date

import pytest

from jobs.financials import metric as fm
from jobs.tests import fin_fixtures as fx
from jobs.tests.test_financials_ratios import ITEMS

LATEST = date(2026, 12, 15)


def rows(name: str) -> list[fm.StatementRow]:
    return [
        fm.StatementRow(s.kind, s.end, s.fiscal_year, s.filed, s.values(), s.sources())
        for s in fx.statements(name)
    ]


def card(rs: list[fm.StatementRow], **kw: object) -> fm.RatiosCard:
    args: dict[str, object] = dict(foreign=False, multi_class=False, splits=[], last_close=60.0,
                                   latest_session=LATEST)  # fmt: skip
    args.update(kw)
    return fm.card(rs, **args)  # type: ignore[arg-type]


def test_ko_card() -> None:
    c = card(rows("ko"))
    m = c.metrics
    assert m["status"] == "ok" and not m["stale"] and m["latest_annual_filed"] == "2026-02-20"
    assert [(p["kind"], p["fiscal_year"]) for p in m["periods"]] == [
        ("TTM", 2026), ("FY", 2025), ("FY", 2024), ("FY", 2023), ("FY", 2022)]  # fmt: skip
    assert all(len(v) == 5 for v in m["values"].values())
    roe = m["values"]["roe"]
    assert roe[1] == [pytest.approx(13107 / 32169, rel=1e-5), "ok", None]
    # Price only for the latest column; book value from the TTM cover-page shares.
    pb = m["values"]["price_to_book"]
    bvps = 37372e6 / 4301.9e6
    assert pb[0][0] == pytest.approx(60 / bvps, rel=1e-3) and pb[1] == [None, "na", "latest_only"]
    assert m["values"]["days_payable"][0] == [None, "na", "missing_accounts_payable"]
    assert c.fy0["roe"] == pytest.approx(13107 / 32169)
    assert [x[1] for x in c.series["dupont"]] == [2022, 2023, 2024, 2025]  # oldest first
    lev = c.series["leverage"][-1]
    assert (
        lev[0] == "2025-12-31" and lev[5] is False and lev[4] == pytest.approx(2861 / 15998, 1e-3)
    )
    assert json.dumps(c.metrics, allow_nan=False) and json.dumps(c.series, allow_nan=False)


def test_split_adjusts_the_cover_page_shares() -> None:
    plain = card(rows("ko")).metrics["values"]["book_value_per_share"][0][0]
    split = card(rows("ko"), splits=[(date(2026, 11, 2), 2.0)])
    assert split.metrics["values"]["book_value_per_share"][0][0] == pytest.approx(plain / 2)


def test_statuses_before_the_ratios() -> None:
    assert card(rows("ko"), foreign=True).metrics == {"status": "foreign"}
    assert card([]).metrics == {"status": "none"}
    stale = card(rows("ko"), latest_session=date(2027, 6, 1)).metrics
    assert stale["status"] == "ok" and stale["stale"]
    multi = card(rows("ko"), multi_class=True).metrics["values"]
    assert multi["book_value_per_share"][0] == [None, "na", "multi_class"]


def test_notes_name_approximate_tags() -> None:
    notes = card(rows("el")).metrics["notes"]
    assert "net_income: includes minority interests" in notes


def synthetic(roe_scale: float) -> fm.RatiosCard:
    items = {**ITEMS, "net_income": ITEMS["net_income"] * roe_scale}
    row = fm.StatementRow("FY", date(2025, 12, 31), 2025, date(2026, 2, 20), items, {})
    return card([row])


def test_sector_medians() -> None:
    cards = {sid: ("Tech", 100 + sid, synthetic(sid)) for sid in range(1, 6)}
    cards[6] = ("Tech", 105, synthetic(5))  # a second share class: counted once
    cards[7] = ("Energy", 200, synthetic(1))
    cards[8] = ("Tech", 300, card([], foreign=True))
    out = fm.sector_medians(cards)
    assert set(out) == {1, 2, 3, 4, 5, 6, 7}
    assert out[1]["roe"][:2] == [pytest.approx(0.6), 5]  # roe 0.2 × (1..5): median 0.6
    assert out[1]["roe"][2] == 0.0 and out[5]["roe"][2] == 100.0
    assert out[7]["roe"] == [None, 1, None]  # fewer than 5 companies
    assert out[1]["gross_margin"] == [pytest.approx(0.4), 5, 50.0]
