"""Financial ratios from statement items (SPEC §6.4). Pure functions.

Each ratio gives a Value: a number with status 'ok', or no number with status 'na' (an input
is missing, or the ratio does not apply) or 'nm' (not meaningful: the denominator is zero or
negative), and a reason code the website turns into a tooltip.

Ending balances throughout; days use 365. The display order, labels and formulas are in
shared/ratios.json, which a test keeps in step with RATIOS here.
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

DAYS = 365.0
STATUTORY_TAX_RATE = 0.21  # US federal, when the effective rate can't be used

RATIOS_JSON = Path(__file__).resolve().parents[2] / "shared" / "ratios.json"

# A denominator that is zero or negative makes the ratio 'nm' with this reason.
NM_REASON = {
    "revenue": "no_revenue",
    "equity": "negative_equity",
    "interest_expense": "no_interest",
    "inventory": "no_inventory",
    "cost_of_revenue": "no_cost_of_revenue",
    "receivables": "no_receivables",
    "debt": "no_debt",
    "purchases": "no_purchases",
    "book_value_per_share": "negative_equity",
}

# Ratios that need a classified balance sheet (current vs non-current items). Days sales
# outstanding is not one: receivables are reported, or not, either way.
NEEDS_CLASSIFIED = {
    "days_inventory",
    "days_payable",
    "cash_conversion_cycle",
    "current_ratio",
    "quick_ratio",
    "cash_ratio",
    "cfo_to_current_liabilities",
}


@dataclass(frozen=True)
class Value:
    value: float | None
    status: str  # 'ok' | 'na' | 'nm'
    reason: str | None = None

    def json(self) -> list[Any]:
        return [self.value, self.status, self.reason]


class Missing(Exception):
    def __init__(self, item: str) -> None:
        self.item = item


class NotMeaningful(Exception):
    def __init__(self, reason: str) -> None:
        self.reason = reason


class NotApplicable(Exception):
    def __init__(self, reason: str) -> None:
        self.reason = reason


@dataclass(frozen=True)
class Context:
    """What a ratio may need besides the period's items."""

    shares: float | None = None  # split-adjusted to the latest session
    multi_class: bool = False
    price: float | None = None  # last close; only for the latest column


class Inputs:
    def __init__(self, items: Mapping[str, float], ctx: Context) -> None:
        self.items = items
        self.ctx = ctx

    def v(self, name: str) -> float:
        x = self.items.get(name)
        if x is None or not math.isfinite(x):
            raise Missing(name)
        return x

    def pos(self, name: str, x: float | None = None) -> float:
        """A denominator: must be present and above zero."""
        x = self.v(name) if x is None else x
        if x <= 0:
            raise NotMeaningful(NM_REASON.get(name, f"nonpositive_{name}"))
        return x

    def opt(self, name: str, default: float = 0.0) -> float:
        x = self.items.get(name)
        return default if x is None or not math.isfinite(x) else x

    def classified(self) -> bool:
        return "current_assets" in self.items or "current_liabilities" in self.items

    def purchases(self) -> float:
        return self.v("cost_of_revenue") - self.v("inventory_start") + self.v("inventory")

    def bvps(self) -> float:
        if self.ctx.multi_class:
            raise NotApplicable("multi_class")
        if self.ctx.shares is None or self.ctx.shares <= 0:
            raise Missing("shares")
        return self.v("equity") / self.ctx.shares


def _days_inventory(i: Inputs) -> float:
    return i.v("inventory") / i.pos("cost_of_revenue") * DAYS


def _days_sales(i: Inputs) -> float:
    return i.v("receivables") / i.pos("revenue") * DAYS


def _days_payable(i: Inputs) -> float:
    return i.v("accounts_payable") / i.pos("purchases", i.purchases()) * DAYS


def _price_to_book(i: Inputs) -> float:
    if i.ctx.price is None:
        raise NotApplicable("latest_only")
    return i.ctx.price / i.pos("book_value_per_share", i.bvps())


RATIOS: dict[str, Callable[[Inputs], float]] = {
    # Profitability
    "gross_margin": lambda i: i.v("gross_profit") / i.pos("revenue"),
    "operating_margin": lambda i: i.v("operating_income") / i.pos("revenue"),
    "ebitda_margin": lambda i: (i.v("operating_income") + i.v("d_and_a")) / i.pos("revenue"),
    "net_margin": lambda i: i.v("net_income") / i.pos("revenue"),
    "roa": lambda i: i.v("net_income") / i.pos("total_assets"),
    "roe": lambda i: i.v("net_income") / i.pos("equity"),
    "book_value_per_share": lambda i: i.bvps(),
    "price_to_book": _price_to_book,
    # Activity
    "asset_turnover": lambda i: i.v("revenue") / i.pos("total_assets"),
    "inventory_turnover": lambda i: i.v("cost_of_revenue") / i.pos("inventory"),
    "days_inventory": _days_inventory,
    "receivables_turnover": lambda i: i.v("revenue") / i.pos("receivables"),
    "days_sales": _days_sales,
    "days_payable": _days_payable,
    "cash_conversion_cycle": lambda i: _days_inventory(i) + _days_sales(i) - _days_payable(i),
    # Financing
    "debt_ratio": lambda i: i.v("total_liabilities") / i.pos("total_assets"),
    "interest_bearing_debt_ratio": lambda i: i.v("debt") / i.pos("total_assets"),
    "lt_liabilities_to_equity": lambda i: i.v("long_term_liabilities") / i.pos("equity"),
    "lt_debt_to_equity": lambda i: i.v("long_term_debt") / i.pos("equity"),
    "average_interest_rate": lambda i: i.v("interest_expense") / i.pos("debt"),
    "interest_coverage": lambda i: i.v("operating_income") / i.pos("interest_expense"),
    "financial_leverage": lambda i: i.v("total_assets") / i.pos("equity"),
    # Liquidity
    "current_ratio": lambda i: i.v("current_assets") / i.pos("current_liabilities"),
    # Inventory counts as 0 when a classified balance sheet reports none.
    "quick_ratio": lambda i: (i.v("current_assets") - i.opt("inventory"))
    / i.pos("current_liabilities"),
    "cash_ratio": lambda i: (i.v("cash") + i.opt("short_term_investments"))
    / i.pos("current_liabilities"),
    "cfo_to_current_liabilities": lambda i: i.v("cfo") / i.pos("current_liabilities"),
    # Solvency
    "cfo_to_total_liabilities": lambda i: i.v("cfo") / i.pos("total_liabilities"),
}


def evaluate(fn: Callable[[Inputs], float], inputs: Inputs) -> Value:
    try:
        x = fn(inputs)
    except Missing as e:
        return Value(None, "na", f"missing_{e.item}")
    except NotApplicable as e:
        return Value(None, "na", e.reason)
    except NotMeaningful as e:
        return Value(None, "nm", e.reason)
    if not math.isfinite(x):
        return Value(None, "nm", "not_finite")
    return Value(x, "ok")


def compute(items: Mapping[str, float], ctx: Context | None = None) -> dict[str, Value]:
    """Every ratio of one period, with the status rules of SPEC §6.4 (4 to 6; rules 1-3 are
    the caller's: foreign filer, no statements, stale)."""
    inputs = Inputs(items, ctx or Context())
    classified = inputs.classified()
    out: dict[str, Value] = {}
    for rid, fn in RATIOS.items():
        if rid in NEEDS_CLASSIFIED and not classified:
            out[rid] = Value(None, "na", "unclassified")
        else:
            out[rid] = evaluate(fn, inputs)
    return out


@dataclass(frozen=True)
class DuPont:
    net_margin: Value
    asset_turnover: Value
    financial_leverage: Value
    roe: Value


def dupont(items: Mapping[str, float]) -> DuPont:
    """ROE = net margin × asset turnover × financial leverage (exact with ending balances)."""
    i = Inputs(items, Context())
    return DuPont(
        evaluate(RATIOS["net_margin"], i),
        evaluate(RATIOS["asset_turnover"], i),
        evaluate(RATIOS["financial_leverage"], i),
        evaluate(RATIOS["roe"], i),
    )


@dataclass(frozen=True)
class Leverage:
    roe: Value
    return_without_debt: Value
    tax_rate: float | None
    statutory: bool  # the 21% fallback was used


def leverage(items: Mapping[str, float]) -> Leverage:
    """ROE beside the return the company would earn without debt:
    (net income + interest × (1 − τ)) / (equity + interest-bearing debt)."""
    i = Inputs(items, Context())
    tax, pretax = items.get("income_tax"), items.get("pretax_income")
    tau: float | None = None
    statutory = True
    if tax is not None and pretax is not None and pretax > 0 and 0 <= tax / pretax <= 1:
        tau, statutory = tax / pretax, False
    rate = STATUTORY_TAX_RATE if tau is None else tau

    def rwd(i: Inputs) -> float:
        capital = i.v("equity") + i.v("debt")
        return (i.v("net_income") + i.v("interest_expense") * (1 - rate)) / i.pos(
            "invested_capital", capital
        )

    return Leverage(evaluate(RATIOS["roe"], i), evaluate(rwd, i), rate, statutory)


def load_definitions(path: Path = RATIOS_JSON) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(path.read_text())
    return data


def ratio_ids(path: Path = RATIOS_JSON) -> list[str]:
    return [r["id"] for g in load_definitions(path)["groups"] for r in g["ratios"]]
