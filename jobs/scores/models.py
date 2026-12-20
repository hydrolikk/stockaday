"""The risk and outlook models (SPEC §6.7), as pure functions over statement items and returns.

Statement items are the dicts `jobs.financials` stores per period (USD). Every model returns a
dict with a "status" ("ok", or why it cannot be computed) and the inputs it used, so the
website can show the working, as it does for the ratios.

Sources:
- Altman (1968), "Financial ratios, discriminant analysis and the prediction of corporate
  bankruptcy"; the Z'' variant for non-manufacturers from Altman, Hartzell and Peck (1995).
- Piotroski (2000), "Value investing: the use of historical financial statement information to
  separate winners from losers".
- Beneish (1999), "The detection of earnings manipulation" (the 8-variable model).
- Jegadeesh and Titman (1993) for the 12-1 month momentum; Novy-Marx (2013) for gross
  profitability as a quality measure.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import pandas as pd

Items = Mapping[str, float]

# Altman zones.
Z_SAFE, Z_DISTRESS = 2.99, 1.81  # original Z, public manufacturers
Z2_SAFE, Z2_DISTRESS = 2.60, 1.10  # Z'', non-manufacturers
# Beneish: above this, the 8-variable model flags a likely manipulator.
M_THRESHOLD = -1.78

# Reverse DCF assumptions (SPEC §6.7). Reviewed once a year: the risk-free rate is about the
# 10-year US Treasury yield, the equity risk premium about Damodaran's implied premium.
RISK_FREE = 0.043
EQUITY_PREMIUM = 0.05
BETA_RANGE = (0.5, 2.0)
DCF_YEARS = 10
TERMINAL_GROWTH = 0.025
GROWTH_RANGE = (-0.5, 1.0)


def _get(items: Items | None, key: str) -> float | None:
    if items is None:
        return None
    v = items.get(key)
    return float(v) if v is not None and math.isfinite(float(v)) else None


def _div(a: float | None, b: float | None) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return a / b


def _r(x: float | None, digits: int = 4) -> float | None:
    return None if x is None or not math.isfinite(x) else round(x, digits)


# --- Altman Z-score ---------------------------------------------------------------------------


def altman(fy0: Items | None, market_cap: float | None, *, manufacturer: bool) -> dict[str, Any]:
    """Z for public manufacturers (SIC 2000-3999), Z'' for everyone else."""
    ta = _get(fy0, "total_assets")
    tl = _get(fy0, "total_liabilities")
    ca, cl = _get(fy0, "current_assets"), _get(fy0, "current_liabilities")
    re_ = _get(fy0, "retained_earnings")
    ebit = _get(fy0, "operating_income")
    if None in (ta, tl, ca, cl, re_, ebit) or not ta or ta <= 0 or not tl or tl <= 0:
        return {"status": "missing"}
    assert ta is not None and tl is not None and ca is not None and cl is not None
    assert re_ is not None and ebit is not None
    x1, x2, x3 = (ca - cl) / ta, re_ / ta, ebit / ta
    if manufacturer:
        sales = _get(fy0, "revenue")
        if sales is None or market_cap is None or market_cap <= 0:
            return {"status": "missing"}
        x4, x5 = market_cap / tl, sales / ta
        z = 1.2 * x1 + 1.4 * x2 + 3.3 * x3 + 0.6 * x4 + 1.0 * x5
        safe, distress, model = Z_SAFE, Z_DISTRESS, "z"
        parts = {"x1": x1, "x2": x2, "x3": x3, "x4": x4, "x5": x5}
    else:
        equity = _get(fy0, "equity")
        if equity is None:
            return {"status": "missing"}
        x4 = equity / tl
        z = 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4
        safe, distress, model = Z2_SAFE, Z2_DISTRESS, "z2"
        parts = {"x1": x1, "x2": x2, "x3": x3, "x4": x4}
    zone = "safe" if z > safe else "distress" if z < distress else "grey"
    return {
        "status": "ok",
        "model": model,
        "z": _r(z, 3),
        "zone": zone,
        "safe": safe,
        "distress": distress,
        "parts": {k: _r(v) for k, v in parts.items()},
    }


# --- Piotroski F-score ------------------------------------------------------------------------

F_SIGNALS = (
    "roa_positive",
    "cfo_positive",
    "roa_up",
    "cfo_above_income",
    "leverage_down",
    "current_ratio_up",
    "no_new_shares",
    "gross_margin_up",
    "asset_turnover_up",
)


def piotroski(
    fy0: Items | None,
    fy1: Items | None,
    fy2: Items | None,
    shares0: float | None,
    shares1: float | None,
) -> dict[str, Any]:
    """Nine pass/fail tests, FY0 against FY1. Assets are taken at the start of each year (the
    previous year end), as in the paper; FY1's start is FY2's end, or FY1's own end if FY2 is
    missing. Every test needs its inputs: one missing input makes the score "missing"."""
    if fy0 is None or fy1 is None:
        return {"status": "missing"}
    ta0_start = _get(fy1, "total_assets")
    ta1_start = _get(fy2, "total_assets") if fy2 is not None else _get(fy1, "total_assets")
    ni0, ni1 = _get(fy0, "net_income"), _get(fy1, "net_income")
    cfo0 = _get(fy0, "cfo")
    roa0, roa1 = _div(ni0, ta0_start), _div(ni1, ta1_start)
    cfo_a = _div(cfo0, ta0_start)

    def lev(fy: Items, ta_start: float | None) -> float | None:
        ltd = _get(fy, "long_term_debt")
        if ltd is None and _get(fy, "total_assets") is not None:
            ltd = 0.0  # no long-term debt reported
        end = _get(fy, "total_assets")
        avg = (end + ta_start) / 2 if end is not None and ta_start is not None else None
        return _div(ltd, avg)

    def cur(fy: Items) -> float | None:
        return _div(_get(fy, "current_assets"), _get(fy, "current_liabilities"))

    def gm(fy: Items) -> float | None:
        return _div(_get(fy, "gross_profit"), _get(fy, "revenue"))

    def turn(fy: Items, ta_start: float | None) -> float | None:
        return _div(_get(fy, "revenue"), ta_start)

    lev0, lev1 = lev(fy0, ta0_start), lev(fy1, ta1_start)
    cr0, cr1 = cur(fy0), cur(fy1)
    gm0, gm1 = gm(fy0), gm(fy1)
    t0, t1 = turn(fy0, ta0_start), turn(fy1, ta1_start)

    signals: dict[str, bool | None] = {
        "roa_positive": None if roa0 is None else roa0 > 0,
        "cfo_positive": None if cfo0 is None else cfo0 > 0,
        "roa_up": None if roa0 is None or roa1 is None else roa0 > roa1,
        "cfo_above_income": None if cfo_a is None or roa0 is None else cfo_a > roa0,
        "leverage_down": None if lev0 is None or lev1 is None else lev0 <= lev1,
        "current_ratio_up": None if cr0 is None or cr1 is None else cr0 > cr1,
        "no_new_shares": None if shares0 is None or shares1 is None else shares0 <= shares1 * 1.005,
        "gross_margin_up": None if gm0 is None or gm1 is None else gm0 > gm1,
        "asset_turnover_up": None if t0 is None or t1 is None else t0 > t1,
    }
    missing = [k for k, v in signals.items() if v is None]
    if missing:
        return {"status": "missing", "missing": missing}
    score = sum(1 for v in signals.values() if v)
    band = "strong" if score >= 7 else "weak" if score <= 3 else "middle"
    return {"status": "ok", "score": score, "band": band, "signals": signals}


# --- Beneish M-score --------------------------------------------------------------------------

M_WEIGHTS = {
    "dsri": 0.920,
    "gmi": 0.528,
    "aqi": 0.404,
    "sgi": 0.892,
    "depi": 0.115,
    "sgai": -0.172,
    "tata": 4.679,
    "lvgi": -0.327,
}
M_CONSTANT = -4.84
# Indices that may be set to 1 (neutral) when their inputs are not reported, as is common
# practice; the others are required.
M_NEUTRAL_OK = ("depi", "sgai", "gmi")


def beneish(fy0: Items | None, fy1: Items | None) -> dict[str, Any]:
    if fy0 is None or fy1 is None:
        return {"status": "missing"}

    def g(fy: Items, k: str) -> float | None:
        return _get(fy, k)

    s0, s1 = g(fy0, "revenue"), g(fy1, "revenue")
    ta0 = g(fy0, "total_assets")

    def gm(fy: Items) -> float | None:
        return _div(g(fy, "gross_profit"), g(fy, "revenue"))

    def aq(fy: Items) -> float | None:
        ca, ppe, ta = g(fy, "current_assets"), g(fy, "ppe_net"), g(fy, "total_assets")
        if ca is None or ppe is None or ta is None or ta == 0:
            return None
        return 1 - (ca + ppe) / ta

    def dep_rate(fy: Items) -> float | None:
        dep, ppe = g(fy, "d_and_a"), g(fy, "ppe_net")
        if dep is None or ppe is None or dep + ppe == 0:
            return None
        return dep / (dep + ppe)

    def lev(fy: Items) -> float | None:
        cl, ltd, ta = g(fy, "current_liabilities"), g(fy, "long_term_debt"), g(fy, "total_assets")
        if cl is None or ta is None or ta == 0:
            return None
        return (cl + (ltd or 0.0)) / ta

    def ratio(a: float | None, b: float | None) -> float | None:
        return None if a is None or b is None or b == 0 else a / b

    gm0, gm1 = gm(fy0), gm(fy1)
    ni0, cfo0 = g(fy0, "net_income"), g(fy0, "cfo")
    idx: dict[str, float | None] = {
        "dsri": ratio(_div(g(fy0, "receivables"), s0), _div(g(fy1, "receivables"), s1)),
        "gmi": ratio(gm1, gm0),
        "aqi": ratio(aq(fy0), aq(fy1)),
        "sgi": _div(s0, s1),
        "depi": ratio(dep_rate(fy1), dep_rate(fy0)),
        "sgai": ratio(_div(g(fy0, "sga"), s0), _div(g(fy1, "sga"), s1)),
        "tata": None if ni0 is None or cfo0 is None or not ta0 else (ni0 - cfo0) / ta0,
        "lvgi": ratio(lev(fy0), lev(fy1)),
    }
    neutral = [k for k in M_NEUTRAL_OK if idx[k] is None]
    for k in neutral:
        idx[k] = 1.0
    missing = [k for k, v in idx.items() if v is None]
    if missing:
        return {"status": "missing", "missing": missing}
    m = M_CONSTANT + sum(M_WEIGHTS[k] * float(v) for k, v in idx.items() if v is not None)
    return {
        "status": "ok",
        "m": _r(m, 3),
        "flag": m > M_THRESHOLD,
        "threshold": M_THRESHOLD,
        "indices": {k: _r(v) for k, v in idx.items()},
        "neutral": neutral,
    }


# --- Market risk ------------------------------------------------------------------------------

RISK_WINDOW = 756  # 3 years of sessions
RISK_MIN_OBS = 250
SHORT_WINDOW, LONG_WINDOW = 63, 252


def market_risk(r: pd.Series) -> dict[str, Any]:
    """Daily total returns, oldest first. VaR and CVaR at 95% over the last 3 years
    (historical), downside deviation (annualised, against 0), and the volatility regime: the
    last 3 months' volatility against the last year's."""
    x = r.dropna().iloc[-RISK_WINDOW:]
    if len(x) < RISK_MIN_OBS:
        return {"status": "insufficient", "obs": int(len(x))}
    arr = x.to_numpy(float)
    var = float(np.quantile(arr, 0.05))
    tail = arr[arr <= var]
    cvar = float(tail.mean()) if len(tail) else var
    down = np.minimum(arr, 0.0)
    downside = float(np.sqrt((down**2).mean()) * math.sqrt(252))
    ell = np.log1p(arr)
    short = float(np.std(ell[-SHORT_WINDOW:], ddof=1) * math.sqrt(252))
    long_ = float(np.std(ell[-LONG_WINDOW:], ddof=1) * math.sqrt(252))
    ratio = short / long_ if long_ > 0 else math.nan
    regime = "calm" if ratio < 0.8 else "stressed" if ratio > 1.25 else "normal"
    worst = float(arr.min())
    return {
        "status": "ok",
        "obs": int(len(arr)),
        "var95": _r(var, 5),
        "cvar95": _r(cvar, 5),
        "downside": _r(downside),
        "sigma_3m": _r(short),
        "sigma_1y": _r(long_),
        "regime_ratio": _r(ratio, 3),
        "regime": regime,
        "worst_day": _r(worst, 5),
    }


def momentum(tr: pd.Series) -> float | None:
    """12-1 month total return: from 252 to 21 sessions ago (the last month is skipped, as
    in the research, because of its short-term reversal)."""
    x = tr.dropna()
    if len(x) < 253:
        return None
    start, end = float(x.iloc[-253]), float(x.iloc[-22])
    return end / start - 1 if start > 0 else None


# --- Reverse DCF ------------------------------------------------------------------------------


def discount_rate(beta: float | None) -> float:
    b = 1.0 if beta is None or not math.isfinite(beta) else beta
    b = min(max(b, BETA_RANGE[0]), BETA_RANGE[1])
    return RISK_FREE + b * EQUITY_PREMIUM


def dcf_value(fcf: float, g: float, r: float) -> float:
    """Value today of `fcf` growing at g for DCF_YEARS, then at TERMINAL_GROWTH forever."""
    total, cash = 0.0, fcf
    for t in range(1, DCF_YEARS + 1):
        cash *= 1 + g
        total += cash / (1 + r) ** t
    terminal = cash * (1 + TERMINAL_GROWTH) / (r - TERMINAL_GROWTH)
    return total + terminal / (1 + r) ** DCF_YEARS


def reverse_dcf(fcf: float | None, ev: float | None, beta: float | None) -> dict[str, Any]:
    """The yearly free-cash-flow growth over 10 years that makes the DCF value equal the
    enterprise value. Solved by bisection; the value rises with g."""
    r = discount_rate(beta)
    base: dict[str, Any] = {
        "discount_rate": _r(r),
        "risk_free": RISK_FREE,
        "equity_premium": EQUITY_PREMIUM,
        "terminal_growth": TERMINAL_GROWTH,
        "years": DCF_YEARS,
        "fcf": fcf,
        "ev": ev,
    }
    if fcf is None or ev is None:
        return {"status": "missing", **base}
    if fcf <= 0:
        return {"status": "negative_fcf", **base}
    if ev <= 0:
        return {"status": "negative_ev", **base}
    lo, hi = GROWTH_RANGE
    if dcf_value(fcf, lo, r) > ev:
        return {"status": "below_range", "implied_growth": lo, **base}
    if dcf_value(fcf, hi, r) < ev:
        return {"status": "above_range", "implied_growth": hi, **base}
    for _ in range(100):
        mid = (lo + hi) / 2
        if dcf_value(fcf, mid, r) < ev:
            lo = mid
        else:
            hi = mid
    return {"status": "ok", "implied_growth": _r((lo + hi) / 2), **base}


def free_cash_flow(items: Items | None) -> float | None:
    cfo, capex = _get(items, "cfo"), _get(items, "capex")
    if cfo is None:
        return None
    return cfo - (capex or 0.0)


def enterprise_value(market_cap: float | None, balance: Items | None) -> float | None:
    if market_cap is None or market_cap <= 0 or balance is None:
        return None
    debt = _get(balance, "debt") or 0.0
    cash = (_get(balance, "cash") or 0.0) + (_get(balance, "short_term_investments") or 0.0)
    return market_cap + debt - cash


# --- Trend ------------------------------------------------------------------------------------


def trend(years: Sequence[tuple[int, Items]]) -> dict[str, Any]:
    """Fiscal years, newest first: revenue growth, operating margin and free cash flow per
    year, the compound revenue growth, and whether growth is speeding up or slowing down."""
    rows = [(fy, it) for fy, it in years if _get(it, "revenue")]
    if len(rows) < 2:
        return {"status": "missing"}
    out = []
    for i, (fy, it) in enumerate(rows):
        rev = _get(it, "revenue")
        prev = _get(rows[i + 1][1], "revenue") if i + 1 < len(rows) else None
        growth = rev / prev - 1 if rev is not None and prev and prev > 0 else None
        out.append(
            {
                "fy": fy,
                "revenue": rev,
                "growth": _r(growth),
                "op_margin": _r(_div(_get(it, "operating_income"), rev)),
                "net_margin": _r(_div(_get(it, "net_income"), rev)),
                "fcf": free_cash_flow(it),
            }
        )
    first, last = _get(rows[-1][1], "revenue"), _get(rows[0][1], "revenue")
    n = len(rows) - 1
    cagr = (last / first) ** (1 / n) - 1 if first and last and first > 0 and last > 0 else None
    growths = [y["growth"] for y in out if y["growth"] is not None]
    pace = "steady"
    if len(growths) >= 2:
        prior = sum(growths[1:]) / len(growths[1:])
        if growths[0] > prior + 0.02:
            pace = "accelerating"
        elif growths[0] < prior - 0.02:
            pace = "slowing"
    margins = [y["op_margin"] for y in out if y["op_margin"] is not None]
    margin_change = margins[0] - margins[-1] if len(margins) >= 2 else None
    return {
        "status": "ok",
        "years": out,
        "cagr": _r(cagr),
        "pace": pace if len(growths) >= 2 else None,
        "margin_change": _r(margin_change),
    }
