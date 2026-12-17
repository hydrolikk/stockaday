"""Ratio formulas and statuses, computed by hand (SPEC §6.4)."""

from __future__ import annotations

import math

import pytest

from jobs.financials import ratios as rt
from jobs.tests import fin_fixtures as fx

ITEMS: dict[str, float] = dict(
    revenue=1000, cost_of_revenue=600, gross_profit=400, operating_income=150, d_and_a=50,
    interest_expense=20, pretax_income=130, income_tax=30, net_income=100, cfo=180,
    total_assets=2000, current_assets=800, cash=100, short_term_investments=50, receivables=200,
    inventory=150, inventory_start=130, current_liabilities=400, accounts_payable=120,
    equity=500, total_liabilities=1500, long_term_liabilities=1100, short_term_debt=100,
    long_term_debt=700, debt=800,
)  # fmt: skip
PURCHASES = 600 - 130 + 150
EXPECTED = {
    "gross_margin": 0.4,
    "operating_margin": 0.15,
    "ebitda_margin": 0.2,
    "net_margin": 0.1,
    "roa": 0.05,
    "roe": 0.2,
    "book_value_per_share": 5.0,
    "price_to_book": 4.0,
    "asset_turnover": 0.5,
    "inventory_turnover": 4.0,
    "days_inventory": 91.25,
    "receivables_turnover": 5.0,
    "days_sales": 73.0,
    "days_payable": 120 / PURCHASES * 365,
    "cash_conversion_cycle": 91.25 + 73.0 - 120 / PURCHASES * 365,
    "debt_ratio": 0.75,
    "interest_bearing_debt_ratio": 0.4,
    "lt_liabilities_to_equity": 2.2,
    "lt_debt_to_equity": 1.4,
    "average_interest_rate": 0.025,
    "interest_coverage": 7.5,
    "financial_leverage": 4.0,
    "current_ratio": 2.0,
    "quick_ratio": 1.625,
    "cash_ratio": 0.375,
    "cfo_to_current_liabilities": 0.45,
    "cfo_to_total_liabilities": 0.12,
}
CTX = rt.Context(shares=100, price=20)


def test_every_ratio_by_hand() -> None:
    out = rt.compute(ITEMS, CTX)
    assert set(out) == set(EXPECTED)
    for rid, want in EXPECTED.items():
        assert out[rid].status == "ok", rid
        assert out[rid].value == pytest.approx(want), rid


def test_ratio_ids_match_the_shared_definitions() -> None:
    assert rt.ratio_ids() == list(rt.RATIOS)
    defs = rt.load_definitions()
    assert {g["id"] for g in defs["groups"]} == {
        "profitability", "activity", "financing", "liquidity", "solvency"}  # fmt: skip
    for g in defs["groups"]:
        for r in g["ratios"]:
            assert r["format"] in {"pct", "times", "days", "usd"} and r["label"] and r["formula"]


def test_dupont_identity() -> None:
    for items in [
        ITEMS,
        *(s.values() for s in fx.statements("el")),
        fx.statements("ko")[0].values(),
    ]:
        d = rt.dupont(items)
        assert d.roe.value == pytest.approx(
            d.net_margin.value * d.asset_turnover.value * d.financial_leverage.value  # type: ignore[operator]
        )


def test_leverage_uses_the_effective_tax_rate() -> None:
    lv = rt.leverage(ITEMS)
    tau = 30 / 130
    assert not lv.statutory and lv.tax_rate == pytest.approx(tau)
    assert lv.roe.value == pytest.approx(0.2)
    assert lv.return_without_debt.value == pytest.approx((100 + 20 * (1 - tau)) / 1300)


@pytest.mark.parametrize(
    "change", [{"pretax_income": -10}, {"income_tax": None}, {"income_tax": 200}]
)
def test_leverage_falls_back_to_21_percent(change: dict[str, float | None]) -> None:
    items = {k: v for k, v in {**ITEMS, **change}.items() if v is not None}
    lv = rt.leverage(items)
    assert lv.statutory and lv.tax_rate == 0.21
    assert lv.return_without_debt.value == pytest.approx((100 + 20 * 0.79) / 1300)


def test_leverage_with_no_invested_capital() -> None:
    lv = rt.leverage({**ITEMS, "equity": -900})
    assert lv.return_without_debt == rt.Value(None, "nm", "nonpositive_invested_capital")
    assert lv.roe == rt.Value(None, "nm", "negative_equity")


def test_not_meaningful_denominators() -> None:
    out = rt.compute({**ITEMS, "equity": -50, "revenue": 0, "interest_expense": 0}, CTX)
    for rid in ("roe", "lt_liabilities_to_equity", "lt_debt_to_equity", "financial_leverage",
                "price_to_book"):  # fmt: skip
        assert out[rid] == rt.Value(None, "nm", "negative_equity"), rid
    assert out["book_value_per_share"] == rt.Value(-0.5, "ok")  # a value, not a ratio to equity
    for rid in ("gross_margin", "net_margin", "days_sales"):
        assert out[rid] == rt.Value(None, "nm", "no_revenue"), rid
    assert out["interest_coverage"] == rt.Value(None, "nm", "no_interest")
    assert out["asset_turnover"].value == 0.0 and out["asset_turnover"].status == "ok"
    no_inventory = rt.compute({**ITEMS, "inventory": 0}, CTX)
    assert no_inventory["inventory_turnover"] == rt.Value(None, "nm", "no_inventory")
    assert no_inventory["quick_ratio"].value == pytest.approx(2.0)


def test_missing_items_and_context() -> None:
    items = {k: v for k, v in ITEMS.items() if k not in ("cost_of_revenue", "debt")}
    out = rt.compute(items)
    assert out["inventory_turnover"] == rt.Value(None, "na", "missing_cost_of_revenue")
    assert out["average_interest_rate"] == rt.Value(None, "na", "missing_debt")
    assert out["book_value_per_share"] == rt.Value(None, "na", "missing_shares")
    assert out["price_to_book"] == rt.Value(None, "na", "latest_only")
    multi = rt.compute(ITEMS, rt.Context(shares=100, multi_class=True, price=20))
    assert multi["book_value_per_share"] == rt.Value(None, "na", "multi_class")
    assert multi["price_to_book"] == rt.Value(None, "na", "multi_class")


def test_unclassified_balance_sheet() -> None:
    items = {k: v for k, v in ITEMS.items() if k not in ("current_assets", "current_liabilities")}
    out = rt.compute(items, CTX)
    for rid in rt.NEEDS_CLASSIFIED:
        assert out[rid] == rt.Value(None, "na", "unclassified"), rid
    assert out["inventory_turnover"].status == "ok"  # not a liquidity measure
    assert out["days_sales"].status == "ok"  # receivables are reported either way


def test_quick_ratio_without_inventory_on_a_classified_sheet() -> None:
    items = {k: v for k, v in ITEMS.items() if k != "inventory"}
    assert rt.compute(items)["quick_ratio"].value == pytest.approx(2.0)


def test_bank_liquidity_is_not_applicable() -> None:
    out = rt.compute(fx.statements("jpm")[0].values())
    for rid in ("current_ratio", "quick_ratio", "cash_ratio", "cfo_to_current_liabilities"):
        assert out[rid] == rt.Value(None, "na", "unclassified")
    assert out["roe"].status == "ok"


def test_negative_equity_company() -> None:
    out = rt.compute(fx.statements("mcd")[0].values())
    assert out["roe"] == rt.Value(None, "nm", "negative_equity")
    assert out["roa"].value == pytest.approx(8563 / 59515)


def test_estee_lauder_against_a_hand_computation() -> None:
    """FY2023-FY2025 from the published statements ($ millions), within 1% (SPEC M9)."""
    by_year = {s.fiscal_year: rt.compute(s.values()) for s in fx.statements("el") if s.kind == "FY"}
    hand = {
        2025: dict(net_margin=-1133 / 14326, roe=-1133 / 3865, financial_leverage=19892 / 3865,
                   debt_ratio=16027 / 19892, lt_debt_to_equity=7314 / 3865,
                   days_inventory=2074 / 3729 * 365, current_ratio=7069 / 5435,
                   asset_turnover=14326 / 19892),
        2024: dict(net_margin=409 / 15608, roe=409 / 5314, financial_leverage=21677 / 5314,
                   debt_ratio=16363 / 21677, lt_debt_to_equity=7267 / 5314,
                   days_inventory=2175 / 4424 * 365, current_ratio=7922 / 5702,
                   asset_turnover=15608 / 21677),
        2023: dict(net_margin=1010 / 15910, roe=1010 / 5585, financial_leverage=23415 / 5585,
                   debt_ratio=17830 / 23415, lt_debt_to_equity=7117 / 5585,
                   days_inventory=2979 / 4564 * 365, current_ratio=9139 / 6240,
                   asset_turnover=15910 / 23415),
    }  # fmt: skip
    for year, ratios in hand.items():
        for rid, want in ratios.items():
            got = by_year[year][rid].value
            assert got is not None and math.isclose(got, want, rel_tol=0.01), (year, rid)
