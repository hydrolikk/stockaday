"""Statement items per fiscal year and TTM, from recorded and hand-made facts (SPEC §6.4)."""

from __future__ import annotations

from datetime import date

import pytest

from jobs.financials import ratios as rt
from jobs.financials import statements as st
from jobs.tests import fin_fixtures as fx

M = 1e6


def d(s: str) -> date:
    return date.fromisoformat(s)


def fact(concept: str, tag: str, start: str | None, end: str, value: float, *,
         form: str = "10-K", filed: str = "2026-02-20", accn: str = "k25") -> st.Fact:  # fmt: skip
    prefix = "dei" if concept == "shares_outstanding" else "us-gaap"
    return st.Fact(concept, f"{prefix}:{tag}", d(start) if start else None, d(end), value,
                   form, d(filed), accn)  # fmt: skip


def by_year(statements: list[st.Statement]) -> dict[int, dict[str, float]]:
    return {s.fiscal_year: s.values() for s in statements if s.kind == "FY"}


# --- Recorded companies ---------------------------------------------------------------------


def test_el_matches_the_published_statements() -> None:
    """Estée Lauder FY2023-FY2025 (years ending 30 June), in $ millions, as in its 10-Ks."""
    years = by_year(fx.statements("el"))
    assert sorted(years) == [2023, 2024, 2025, 2026]  # FY0 is FY2026
    expected = {
        2023: dict(revenue=15910, equity=5585, total_liabilities=17830, long_term_debt=7117,
                   short_term_debt=997, inventory=2979, inventory_start=2920, net_income=1010),
        2024: dict(revenue=15608, equity=5314, total_liabilities=16363, long_term_debt=7267,
                   short_term_debt=504, inventory=2175, inventory_start=2979, net_income=409),
        2025: dict(revenue=14326, equity=3865, total_liabilities=16027, long_term_debt=7314,
                   short_term_debt=3, inventory=2074, inventory_start=2175, net_income=-1133),
    }  # fmt: skip
    for year, items in expected.items():
        for name, value in items.items():
            assert years[year][name] == value * M, (year, name)
    assert years[2025]["debt"] == 7317 * M


def test_el_periods_and_order() -> None:
    sts = fx.statements("el")
    assert [(s.kind, s.end) for s in sts] == [
        ("FY", d("2026-06-30")),
        ("FY", d("2025-06-30")),
        ("FY", d("2024-06-30")),
        ("FY", d("2023-06-30")),
        ("TTM", d("2026-09-30")),
    ]
    fy0 = sts[0]
    assert (fy0.start, fy0.filed, fy0.accession_no) == (
        d("2025-07-01"), d("2026-08-19"), "0001001250-26-000041")  # fmt: skip
    assert "shares" not in fy0.values()  # no single cover-page count (class A and class B)


def test_el_ttm_pools_tags_across_the_10k_and_the_10qs() -> None:
    """The 10-K tags ProfitLoss and the 10-Qs NetIncomeLoss: the derived Q4 needs both."""
    ttm = fx.statements("el")[-1]
    assert ttm.kind == "TTM" and ttm.start == d("2025-10-01")
    assert ttm.values()["net_income"] == 368 * M
    src = ttm.sources()["net_income"]
    assert src["tag"] == ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss"]
    assert src["ttm"] == ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"]
    assert src["derived_quarters"] == 1
    assert src["note"] == "includes minority interests"


def test_walmart_fiscal_year_ends_in_january() -> None:
    sts = fx.statements("wmt")
    years = by_year(sts)
    assert [s.end for s in sts if s.kind == "FY"][:2] == [d("2026-01-31"), d("2025-01-31")]
    assert years[2026]["revenue"] == 713163 * M
    assert years[2026]["inventory_start"] == years[2025]["inventory"]
    ttm = sts[-1]
    assert (ttm.kind, ttm.end) == ("TTM", d("2026-10-31"))
    assert ttm.values()["shares"] > 7.9e9


def test_mcdonalds_negative_equity_is_kept() -> None:
    years = by_year(fx.statements("mcd"))
    assert years[2025]["equity"] == -1791 * M
    assert years[2025]["total_liabilities"] == 61306 * M


def test_bank_has_no_classified_balance_sheet() -> None:
    fy0 = fx.statements("jpm")[0].values()
    assert "current_assets" not in fy0 and "current_liabilities" not in fy0
    assert "short_term_investments" not in fy0  # only assumed 0 on a classified balance sheet
    assert fy0["revenue"] == 182447 * M and fy0["equity"] == 362438 * M


def test_ttm_balance_items_keep_the_10k_tag() -> None:
    """KO's 10-K has trade payables; its 10-Qs only payables plus accrued expenses."""
    sts = fx.statements("ko")
    assert sts[0].sources()["accounts_payable"]["tag"] == "us-gaap:AccountsPayableTradeCurrent"
    assert sts[0].values()["accounts_payable"] == 5649 * M
    assert "accounts_payable" not in sts[-1].values()


# --- Hand-made facts ------------------------------------------------------------------------


K25 = st.Report("10-K", d("2025-12-31"), "k25", d("2026-02-20"))
K24 = st.Report("10-K", d("2024-12-31"), "k24", d("2025-02-20"))


def test_restatement_latest_filing_wins() -> None:
    year = ("2024-01-01", "2024-12-31")
    facts = [
        fact("revenue", "Revenues", *year, 100, filed="2025-02-20", accn="k24"),
        fact("revenue", "Revenues", *year, 90, filed="2026-02-20", accn="k25"),
        fact("revenue", "Revenues", "2025-01-01", "2025-12-31", 120),
    ]
    sts = st.build(facts, [K24, K25])
    assert by_year(sts) == {2025: {"revenue": 120}, 2024: {"revenue": 90}}
    assert sts[1].accession_no == "k24"  # the year's own report, its values restated
    assert sts[1].sources()["revenue"]["accession_no"] == "k25"


def test_tag_switch_between_years() -> None:
    facts = [
        fact("revenue", "SalesRevenueNet", "2024-01-01", "2024-12-31", 100, accn="k24"),
        fact("revenue", "RevenueFromContractWithCustomerExcludingAssessedTax",
             "2025-01-01", "2025-12-31", 120),
    ]  # fmt: skip
    sts = st.build(facts, [K24, K25])
    assert [s.sources()["revenue"]["tag"] for s in sts] == [
        "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
        "us-gaap:SalesRevenueNet",
    ]


def test_a_refiled_10k_for_the_same_year_wins() -> None:
    refiled = st.Report("10-K", d("2025-12-31"), "k25b", d("2026-03-30"))
    facts = [fact("revenue", "Revenues", "2025-01-01", "2025-12-31", 120)]
    sts = st.build(facts, [refiled, K25])
    assert len(sts) == 1 and sts[0].accession_no == "k25b"


def test_at_most_four_years_and_none_without_us_gaap() -> None:
    reports = [st.Report("10-K", d(f"{y}-12-31"), f"k{y}", d(f"{y + 1}-02-20"))
               for y in range(2019, 2026)]  # fmt: skip
    facts = [fact("revenue", "Revenues", f"{y}-01-01", f"{y}-12-31", y) for y in range(2019, 2026)]
    sts = st.build(facts, reports)
    assert [s.fiscal_year for s in sts] == [2025, 2024, 2023, 2022]
    assert st.build([], reports) == []


def quarter_facts() -> list[st.Fact]:
    """FY2025 net income 400 (10-K, ProfitLoss), quarters in the 10-Qs (NetIncomeLoss)."""
    q = [("2025-01-01", "2025-03-31", 90), ("2025-04-01", "2025-06-30", 100),
         ("2025-07-01", "2025-09-30", 110),
         ("2026-01-01", "2026-03-31", 120), ("2026-04-01", "2026-06-30", 130),
         ("2026-07-01", "2026-09-30", 140)]  # fmt: skip
    out = [fact("net_income", "ProfitLoss", "2025-01-01", "2025-12-31", 400)]
    out += [
        fact("net_income", "NetIncomeLoss", s, e, v, form="10-Q", accn=f"q{e}") for s, e, v in q
    ]
    out += [
        fact("total_assets", "Assets", None, "2025-12-31", 1000),
        fact("total_assets", "Assets", None, "2026-09-30", 1100, form="10-Q", accn="q3"),
        fact("shares_outstanding", "EntityCommonStockSharesOutstanding", None, "2026-10-20", 50,
             form="10-Q", accn="q3"),
    ]  # fmt: skip
    return out


def test_ttm_with_a_derived_fourth_quarter() -> None:
    q3 = st.Report("10-Q", d("2026-09-30"), "q3", d("2026-10-30"))
    sts = st.build(quarter_facts(), [K25, q3])
    ttm = sts[-1]
    assert (ttm.kind, ttm.start, ttm.end, ttm.accession_no) == (
        "TTM", d("2025-10-01"), d("2026-09-30"), "q3")  # fmt: skip
    # Q4 2025 = 400 − 90 − 100 − 110 = 100, then 120 + 130 + 140.
    assert ttm.values() == {"net_income": 490, "total_assets": 1100, "shares": 50}
    assert ttm.sources()["net_income"]["derived_quarters"] == 1
    assert ttm.sources()["shares"]["as_of"] == "2026-10-20"


def test_no_ttm_without_a_later_10q_or_with_a_gap() -> None:
    assert [s.kind for s in st.build(quarter_facts(), [K25])] == ["FY"]
    gap = [f for f in quarter_facts() if f.start != d("2026-04-01")]  # Q2 2026 missing
    q3 = st.Report("10-Q", d("2026-09-30"), "q3", d("2026-10-30"))
    ttm = st.build(gap, [K25, q3])[-1]
    assert ttm.kind == "TTM" and "net_income" not in ttm.values()


def test_multi_class_cover_page() -> None:
    facts = [
        fact("revenue", "Revenues", "2025-01-01", "2025-12-31", 120),
        fact("shares_outstanding", "EntityCommonStockSharesOutstanding", None, "2026-02-10", 300),
        fact("shares_outstanding", "EntityCommonStockSharesOutstanding", None, "2026-02-10", 80),
    ]
    sts = st.build(facts, [K25])
    assert sts[0].sources()["shares"] == {"multi_class": True}


# --- Building blocks ------------------------------------------------------------------------


def lookups(flows: dict[str, float], balances: dict[str, float], before: dict[str, float]):  # type: ignore[no-untyped-def]
    def get(table: dict[str, float]):  # type: ignore[no-untyped-def]
        return lambda c: st.Item(table[c], {"tag": f"us-gaap:{c}"}) if c in table else None

    return get(flows), get(balances), get(before)


def test_derived_items() -> None:
    items = st.build_items(*lookups(
        dict(revenue=100, cost_of_revenue=60, depreciation=5, amortization_intangibles=2,
             interest_net_nonoperating=-4, pretax_domestic=10, pretax_foreign=8),
        dict(current_assets=50, current_liabilities=30, equity_with_nci=70,
             liabilities_and_equity=200, long_term_debt_current=3, commercial_paper=2,
             long_term_debt_total=40, inventory=9),
        dict(inventory=7),
    ))  # fmt: skip
    v = {k: i.value for k, i in items.items()}
    assert v == dict(
        revenue=100, cost_of_revenue=60, gross_profit=40, d_and_a=7, interest_expense=4,
        pretax_income=18, current_assets=50, inventory=9, current_liabilities=30,
        short_term_investments=0, inventory_start=7, equity=70, total_liabilities=130,
        long_term_liabilities=100, short_term_debt=5, long_term_debt=37, debt=42,
    )  # fmt: skip
    assert items["interest_expense"].source["note"] == "net of interest income"
    assert items["equity"].source["note"] == "includes minority interests"
    assert items["gross_profit"].source["derived"] == "revenue − cost_of_revenue"


def test_operating_income_from_total_costs_when_not_tagged() -> None:
    """PJT: no OperatingIncomeLoss line, only Revenues and CostsAndExpenses."""
    items = st.build_items(*lookups(
        dict(revenue=1200, costs_and_expenses=1000),
        dict(receivables=300),
        {},
    ))  # fmt: skip
    assert items["operating_income"].value == 200
    assert items["operating_income"].source["note"] == "revenue minus total costs and expenses"
    assert items["receivables"].value == 300
    tagged = st.build_items(
        *lookups(dict(revenue=1200, costs_and_expenses=1000, operating_income=150), {}, {})
    )
    assert tagged["operating_income"].value == 150  # the tag wins


def test_interest_income_is_not_an_expense_and_long_term_debt_may_include_current() -> None:
    items = st.build_items(*lookups(
        dict(interest_net_nonoperating=4), dict(long_term_debt_total=40), {}))  # fmt: skip
    assert "interest_expense" not in items
    assert items["long_term_debt"].value == 40
    assert items["long_term_debt"].source["note"] == "may include the current portion"
    assert items["debt"].value == 40 and "short_term_debt" not in items


@pytest.mark.parametrize(
    ("balances", "debt"),
    [({"debt_current": 6, "short_term_borrowings": 99}, 6),  # DebtCurrent wins over parts
     ({"short_term_borrowings": 1, "long_term_debt_noncurrent": 10}, 11)],
)  # fmt: skip
def test_debt(balances: dict[str, float], debt: float) -> None:
    items = st.build_items(*lookups({}, balances, {}))
    assert items["debt"].value == debt


def test_pjt_operating_income_and_receivables_on_an_unclassified_sheet() -> None:
    """PJT (advisory bank): no OperatingIncomeLoss, receivables tagged AccountsReceivableNet."""
    fy = next(s for s in fx.statements("pjt") if s.kind == "FY" and s.fiscal_year == 2025)
    v = fy.values()
    assert v["operating_income"] == pytest.approx(v["revenue"] - 1_370_752_000, rel=1e-6)
    assert v["operating_income"] == pytest.approx(v["pretax_income"])  # no debt, no other income
    assert fy.sources()["operating_income"]["derived"] == "revenue − CostsAndExpenses"
    assert fy.sources()["receivables"]["tag"] == "us-gaap:AccountsReceivableNet"
    out = rt.compute(v)
    assert out["operating_margin"].value == pytest.approx(0.2001, abs=1e-3)
    assert out["days_sales"].status == "ok"
    assert out["current_ratio"].reason == "unclassified"
