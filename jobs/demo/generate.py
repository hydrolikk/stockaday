"""Simulated data for the demo's fictional companies (SPEC §5.5). Pure functions, no database.

Deterministic: each day's random draws come from a seed made of that day's date, so building
through a later date only adds days and never changes the ones already shown.

Model, per session t and stock i (log returns):
  r_it = drift_i + beta_i * m_t + 0.6 * s_sector(i),t + e_it (+ a jump on earnings days)
with fat-tailed (Student t, 4 degrees of freedom) market, sector and own moves. Fundamentals
grow at the sector's rate with noise; the starting price is the starting earnings times the
sector's P/E, so valuations start sensible and then drift with the prices.
"""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np

from jobs.demo.companies import COMPANIES, Company, Sector

START = date(2021, 1, 4)  # first simulated session
FIRST_FY = 2021
BENCHMARK = "^GSPC"
NEW_YORK = ZoneInfo("America/New_York")
FILING_URL = "/about#demo"  # filings are fictional: their links explain that
SUMMARY_MODEL = "demo-template"

TRADING_DAYS = 252
MARKET_DRIFT, MARKET_VOL = 0.08, 0.17
SECTOR_VOL = 0.10
PULL = 0.8  # yearly speed at which prices return towards earnings x the starting P/E
T_DF = 4  # Student t: fat tails; its variance is df / (df - 2)
T_SCALE = math.sqrt((T_DF - 2) / T_DF)
QUARTER_WEIGHTS = (0.24, 0.25, 0.25, 0.26)
ASSETS_PER_REVENUE = {
    "Technology": 1.5,
    "Health Care": 1.9,
    "Financials": 9.0,
    "Energy": 1.6,
    "Consumer Staples": 1.0,
    "Industrials": 1.2,
}
SECTORS: list[str] = sorted({c.sector.name for c in COMPANIES})

TAGS = {
    "revenue": "Revenues",
    "cost_of_revenue": "CostOfGoodsAndServicesSold",
    "operating_income": "OperatingIncomeLoss",
    "d_and_a": "DepreciationDepletionAndAmortization",
    "interest_expense": "InterestExpenseNonoperating",
    "pretax_income": "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItems"
    "NoncontrollingInterest",
    "income_tax": "IncomeTaxExpenseBenefit",
    "net_income": "NetIncomeLoss",
    "cfo": "NetCashProvidedByUsedInOperatingActivities",
    "total_assets": "Assets",
    "current_assets": "AssetsCurrent",
    "cash": "CashAndCashEquivalentsAtCarryingValue",
    "short_term_investments": "ShortTermInvestments",
    "receivables": "AccountsReceivableNetCurrent",
    "inventory": "InventoryNet",
    "inventory_start": "InventoryNet",
    "total_liabilities": "Liabilities",
    "current_liabilities": "LiabilitiesCurrent",
    "long_term_liabilities": "LiabilitiesNoncurrent",
    "accounts_payable": "AccountsPayableCurrent",
    "short_term_debt": "DebtCurrent",
    "long_term_debt": "LongTermDebtNoncurrent",
    "equity": "StockholdersEquity",
}


def _seed(*key: object) -> int:
    digest = hashlib.sha256("|".join(map(str, key)).encode()).digest()
    return int.from_bytes(digest[:8], "big")


def rng(*key: object) -> np.random.Generator:
    return np.random.default_rng(_seed(*key))


# --- Calendar ---------------------------------------------------------------------------------


def _holiday(d: date) -> bool:
    return (d.month, d.day) in {(1, 1), (7, 4), (12, 25)}


def is_session(d: date) -> bool:
    return d.weekday() < 5 and not _holiday(d)


def sessions(start: date, end: date) -> list[date]:
    out, d = [], start
    while d <= end:
        if is_session(d):
            out.append(d)
        d += timedelta(days=1)
    return out


def next_session(d: date) -> date:
    """d itself if it is a session, else the next one."""
    while not is_session(d):
        d += timedelta(days=1)
    return d


def latest_session(now: datetime) -> date:
    """The latest session whose close (16:00 New York) has passed at `now`."""
    local = now.astimezone(NEW_YORK)
    d = local.date() if local.time() >= time(16, 0) else local.date() - timedelta(days=1)
    while not is_session(d):
        d -= timedelta(days=1)
    return d


def _ny(d: date, hh: int, mm: int) -> datetime:
    return datetime.combine(d, time(hh, mm), NEW_YORK).astimezone(UTC)


# --- Company constants ------------------------------------------------------------------------


@dataclass(frozen=True)
class Profile:
    """A company's fixed numbers, drawn once from its ticker."""

    company: Company
    revenue0: float  # FY2020 revenue
    net_margin: float
    gross_margin: float | None
    growth: float
    vol: float
    beta: float
    leverage: float
    dividend_yield: float  # 0: pays none
    price0: float
    shares0: float
    report_lag: int  # days from quarter end to the earnings release


def profile(c: Company) -> Profile:
    s: Sector = c.sector
    g = rng(c.ticker, "profile")
    revenue0 = float(np.exp(g.uniform(np.log(2e9), np.log(60e9))))
    margin = s.net_margin * g.uniform(0.6, 1.4)
    gross = None if s.gross_margin is None else min(0.9, s.gross_margin * g.uniform(0.8, 1.2))
    pays = s.dividend_yield >= 0.01 or g.random() < 0.4
    dy = s.dividend_yield * g.uniform(0.5, 1.5) if pays else 0.0
    price0 = float(np.exp(g.uniform(np.log(18), np.log(260))))
    mcap0 = revenue0 * margin * s.pe * g.uniform(0.75, 1.3)
    return Profile(
        company=c,
        revenue0=revenue0,
        net_margin=margin,
        gross_margin=gross,
        growth=s.growth * g.uniform(0.5, 1.5),
        vol=s.vol * g.uniform(0.8, 1.25),
        beta=s.beta * g.uniform(0.8, 1.2),
        leverage=min(0.93, s.leverage * g.uniform(0.85, 1.1)),
        dividend_yield=dy,
        price0=price0,
        shares0=mcap0 / price0,
        report_lag=21 + int(g.integers(0, 18)),
    )


PROFILES = [profile(c) for c in COMPANIES]


# --- Quarterly reports ------------------------------------------------------------------------


@dataclass(frozen=True)
class Quarter:
    year: int
    q: int  # 1..4
    start: date
    end: date
    revenue: float
    net_income: float
    shares: float
    release: date  # earnings 8-K session (before the open)
    report_filed: date  # 10-Q / 10-K: the evening after the release

    @property
    def eps(self) -> float:
        return self.net_income / self.shares


def _quarter_bounds(year: int, q: int) -> tuple[date, date]:
    start = date(year, 3 * q - 2, 1)
    end = (date(year + 1, 1, 1) if q == 4 else date(year, 3 * q + 1, 1)) - timedelta(days=1)
    return start, end


def quarters(p: Profile, through: date) -> list[Quarter]:
    """Every quarter from FY2021 whose 10-Q/10-K was filed by `through`."""
    out: list[Quarter] = []
    year = FIRST_FY
    while True:
        for q in range(1, 5):
            start, end = _quarter_bounds(year, q)
            lag = p.report_lag + (10 if q == 4 else 0)
            release = next_session(end + timedelta(days=lag))
            filed = release + timedelta(days=1)
            if filed > through:
                return out
            g = rng(p.company.ticker, "quarter", year, q)
            years = (end - date(2020, 12, 31)).days / 365.25
            revenue = (
                p.revenue0 * (1 + p.growth) ** years * QUARTER_WEIGHTS[q - 1] * g.normal(1, 0.03)
            )
            net_income = revenue * p.net_margin * g.normal(1, 0.08)
            shares = p.shares0 * 0.99**years  # 1% a year of buybacks
            out.append(Quarter(year, q, start, end, revenue, net_income, shares, release, filed))
        year += 1


def _accession(p: Profile, year: int, n: int) -> str:
    return f"{p.company.cik:010d}-{year % 100:02d}-{n:06d}"


def report_accession(qt: Quarter, p: Profile) -> str:
    return _accession(p, qt.report_filed.year, 2 * qt.q)


def release_accession(qt: Quarter, p: Profile) -> str:
    return _accession(p, qt.release.year, 2 * qt.q - 1)


# --- Prices -----------------------------------------------------------------------------------


@dataclass
class Prices:
    days: list[date]
    close: np.ndarray  # (days, stocks)
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    volume: np.ndarray
    index: np.ndarray  # (days,)
    dividends: dict[tuple[int, date], float] = field(default_factory=dict)  # (stock, ex-date)


def _t(g: np.random.Generator, size: int | None = None) -> Any:
    return g.standard_t(T_DF, size) * T_SCALE


def dividend_dates(p: Profile, through: date) -> list[date]:
    if p.dividend_yield <= 0:
        return []
    day = 3 + p.company.index % 20
    out = []
    for year in range(START.year, through.year + 1):
        for month in (2, 5, 8, 11):
            d = next_session(date(year, month, day))
            if START < d <= through:
                out.append(d)
    return out


def prices(through: date) -> Prices:
    days = sessions(START, through)
    n, k = len(days), len(PROFILES)
    sector_of = np.array([SECTORS.index(p.company.sector.name) for p in PROFILES])
    beta = np.array([p.beta for p in PROFILES])
    vol = np.array([p.vol for p in PROFILES]) / math.sqrt(TRADING_DAYS)
    # Prices grow with earnings on average (the market's own drift is taken out of the beta
    # term), and are pulled back towards earnings x the starting P/E, so valuations stay sensible.
    drift = (np.array([p.growth for p in PROFILES]) - beta * MARKET_DRIFT) / TRADING_DAYS
    growth = np.array([p.growth for p in PROFILES])
    price0 = np.array([p.price0 for p in PROFILES])
    releases = {(i, qt.release) for i, p in enumerate(PROFILES) for qt in quarters(p, through)}
    divs = {(i, d) for i, p in enumerate(PROFILES) for d in dividend_dates(p, through)}

    market = np.empty(n)
    ret = np.empty((n, k))
    gap = np.empty((n, k))
    wick = np.empty((n, 2, k))
    vnoise = np.empty((n, k))
    for t, d in enumerate(days):
        g = rng("day", d.isoformat())
        market[t] = MARKET_DRIFT / TRADING_DAYS + _t(g) * MARKET_VOL / math.sqrt(TRADING_DAYS)
        sector = _t(g, len(SECTORS)) * SECTOR_VOL / math.sqrt(TRADING_DAYS)
        own = _t(g, k) * vol
        jump = g.normal(0, 0.045, k)
        ret[t] = drift - 0.5 * vol**2 + beta * market[t] + 0.6 * sector[sector_of] + own
        for i in range(k):
            if (i, d) in releases:
                ret[t, i] += jump[i]
        gap[t] = g.normal(0, 0.3, k) * vol
        wick[t] = np.abs(g.normal(0, 0.45, (2, k))) * vol[None, :]
        vnoise[t] = g.normal(0, 0.28, k)

    close = np.empty((n, k))
    dividends: dict[tuple[int, date], float] = {}
    level = price0.copy()
    for t, d in enumerate(days):
        fair = price0 * (1 + growth) ** ((d - START).days / 365.25)
        level = level * np.exp(ret[t] + PULL / TRADING_DAYS * np.log(fair / level))
        for i in range(k):
            if (i, d) in divs:
                cash = round(float(close[t - 1, i]) * PROFILES[i].dividend_yield / 4, 2)
                if cash > 0:
                    dividends[(i, d)] = cash
                    level[i] -= cash
        close[t] = level
    close = np.round(close, 2)
    prev = np.vstack([close[:1], close[:-1]])
    open_ = np.round(prev * np.exp(gap), 2)
    high = np.round(np.maximum(open_, close) * (1 + wick[:, 0]), 2)
    low = np.round(np.minimum(open_, close) * (1 - wick[:, 1]), 2)

    shares = np.array([p.shares0 for p in PROFILES])
    turnover = 0.004 * np.exp(vnoise + 12 * np.abs(ret))  # share of the company traded a day
    volume = np.round(shares[None, :] * turnover).astype(np.int64)
    for i, d in releases:
        if d in days:
            volume[days.index(d), i] = int(volume[days.index(d), i] * 2.5)
    index = np.round(4000 * np.exp(np.cumsum(market)), 2)
    return Prices(days, close, open_, high, low, volume, index, dividends)


# --- Statements -------------------------------------------------------------------------------


def _items(p: Profile, quarters4: list[Quarter], balance_at: Quarter) -> dict[str, float]:
    revenue = sum(q.revenue for q in quarters4)
    ni = sum(q.net_income for q in quarters4)
    years = (balance_at.end - date(2020, 12, 31)).days / 365.25
    annual = p.revenue0 * (1 + p.growth) ** years
    # Each period's balance sheet and margins wander a little, so ratios change year to year.
    g = rng(p.company.ticker, "items", balance_at.end.isoformat())
    j = g.normal(1, 0.06, 8)
    assets = annual * ASSETS_PER_REVENUE[p.company.sector.name] * j[0]
    liabilities = assets * min(0.95, p.leverage * g.normal(1, 0.03))
    lt_debt = liabilities * (0.12 if p.gross_margin is None else 0.45)
    st_debt = assets * 0.02
    d_and_a = revenue * 0.04
    pretax = ni / 0.79
    it: dict[str, float] = {
        "revenue": revenue,
        "operating_income": pretax + (lt_debt + st_debt) * 0.045,
        "d_and_a": d_and_a,
        "interest_expense": (lt_debt + st_debt) * 0.045,
        "pretax_income": pretax,
        "income_tax": pretax - ni,
        "net_income": ni,
        "cfo": ni * 1.15 * j[1] + d_and_a,
        "total_assets": assets,
        "cash": assets * 0.08 * j[2],
        "short_term_investments": assets * 0.03 * j[3],
        "receivables": revenue * 0.12 * j[4],
        "total_liabilities": liabilities,
        "short_term_debt": st_debt,
        "long_term_debt": lt_debt,
        "debt": st_debt + lt_debt,
        "equity": assets - liabilities,
        "shares": balance_at.shares,
    }
    if p.gross_margin is not None:
        cost = revenue * (1 - min(0.9, p.gross_margin * g.normal(1, 0.025)))
        inventory = cost * 0.2 * j[5]
        it |= {
            "cost_of_revenue": cost,
            "gross_profit": revenue - cost,
            "current_assets": assets * 0.34 * j[6],
            "inventory": inventory,
            "inventory_start": inventory / (1 + p.growth),
            "current_liabilities": assets * 0.2,
            "long_term_liabilities": liabilities - assets * 0.2,
            "accounts_payable": revenue * 0.08 * j[7],
        }
    return {key: round(v, 0) if key != "shares" else round(v) for key, v in it.items()}


def _sources(items: dict[str, float], acc: str, filed: date) -> dict[str, Any]:
    out: dict[str, Any] = {
        k: {"tag": f"us-gaap:{TAGS[k]}", "accession_no": acc, "filed": filed.isoformat()}
        for k in items
        if k in TAGS
    }
    if "gross_profit" in items:
        out["gross_profit"] = {
            "derived": "revenue − cost_of_revenue",
            "parts": [{"tag": "us-gaap:Revenues"}, {"tag": "us-gaap:CostOfGoodsAndServicesSold"}],
        }
    out["debt"] = {"derived": "short_term_debt + long_term_debt", "parts": []}
    out["shares"] = {
        "tag": "dei:EntityCommonStockSharesOutstanding",
        "accession_no": acc,
        "as_of": (filed - timedelta(days=2)).isoformat(),
    }
    return out


# --- The whole data set -----------------------------------------------------------------------


@dataclass
class DemoData:
    through: date
    securities: list[tuple[Any, ...]]
    sec_companies: list[tuple[Any, ...]]
    daily_prices: list[tuple[Any, ...]]
    benchmark_prices: list[tuple[Any, ...]]
    corporate_actions: list[tuple[Any, ...]]
    filings: list[tuple[Any, ...]]
    fundamental_facts: list[tuple[Any, ...]]
    financial_statements: list[tuple[Any, ...]]
    summaries: list[tuple[Any, ...]]
    picks: list[tuple[Any, ...]]


def _pct(x: float) -> str:
    return f"{abs(x) * 100:.0f}%"


def summary(p: Profile, i: int, px: Prices, qs: list[Quarter], sector_month: float) -> str:
    """The 'Lately' points: what the simulated data shows, one point per line."""
    c = px.close[:, i]
    month = c[-1] / c[max(0, len(c) - 22)] - 1
    rel = "more than" if month > sector_month else "less than"
    if abs(month - sector_month) < 0.01:
        rel = "about as much as"
    verb = "rose" if month >= 0 else "fell"
    points = [f"The stock {verb} {_pct(month)} over the past month, {rel} its sector."]
    if len(qs) >= 5:
        last, year_ago = qs[-1], qs[-5]
        growth = last.revenue / year_ago.revenue - 1
        direction = "up" if growth >= 0 else "down"
        points.append(
            f"Quarterly results on {last.release:%-d %B} showed revenue {direction}"
            f" {_pct(growth)} from a year earlier."
        )
    hi = float(np.max(c[-TRADING_DAYS:]))
    if c[-1] < 0.8 * hi:
        points.append(f"It trades {_pct(1 - c[-1] / hi)} below its 52-week high.")
    elif c[-1] >= 0.97 * hi:
        points.append("It trades close to its 52-week high.")
    return "\n".join(points)


def picks(through: date, today: date, history_days: int = 120) -> list[tuple[Any, ...]]:
    """One fictional stock a day, every stock once per cycle, today's and tomorrow's included."""
    out = []
    k = len(COMPANIES)
    d = today - timedelta(days=history_days)
    while d <= today + timedelta(days=1):
        n = (d - START).days
        order = rng("picks", n // k).permutation(k)
        out.append((d, int(order[n % k]) + 1, "random"))
        d += timedelta(days=1)
    return out


def build(through: date, today: date | None = None) -> DemoData:
    """Everything the demo database holds, for sessions up to `through`."""
    today = today or through
    px = prices(through)
    Rows = list[tuple[Any, ...]]
    securities: Rows = []
    companies: Rows = []
    daily: Rows = []
    actions: Rows = []
    filings: Rows = []
    facts: Rows = []
    statements: Rows = []
    summaries: Rows = []
    all_q = [quarters(p, through) for p in PROFILES]
    month = px.close[-1] / px.close[max(0, len(px.days) - 22)] - 1
    for i, p in enumerate(PROFILES):
        c = p.company
        securities.append((i + 1, c.ticker, c.name, c.cik, c.sic, START))
        companies.append(
            (c.cik, c.name.upper(), "operating", c.sic, c.sic_description, "10-K", [c.ticker])
        )
        for t, d in enumerate(px.days):
            daily.append(
                (
                    i + 1,
                    d,
                    float(px.open[t, i]),
                    float(px.high[t, i]),
                    float(px.low[t, i]),
                    float(px.close[t, i]),
                    int(px.volume[t, i]),
                )
            )
        for (j, d), cash in px.dividends.items():
            if j == i:
                actions.append((i + 1, d, "dividend", cash))
        qs = all_q[i]
        for qt in qs:
            rel_acc, rep_acc = release_accession(qt, p), report_accession(qt, p)
            annual = qt.q == 4
            filings.append(
                (
                    rel_acc,
                    c.cik,
                    "8-K",
                    False,
                    _ny(qt.release, 6, 58),
                    qt.end,
                    ["2.02", "9.01"],
                    True,
                    "8-K — Earnings release (Item 2.02)",
                    FILING_URL,
                    qt.release,
                )
            )
            filings.append(
                (
                    rep_acc,
                    c.cik,
                    "10-K" if annual else "10-Q",
                    False,
                    _ny(qt.report_filed, 16, 30),
                    qt.end,
                    None,
                    False,
                    "10-K — Annual report" if annual else "10-Q — Quarterly report",
                    FILING_URL,
                    next_session(qt.report_filed + timedelta(days=1)),
                )
            )
            form = "10-K" if annual else "10-Q"
            facts.append(
                (
                    c.cik,
                    "shares_outstanding",
                    None,
                    qt.report_filed - timedelta(days=2),
                    round(qt.shares),
                    "shares",
                    form,
                    "FY" if annual else f"Q{qt.q}",
                    qt.report_filed,
                    rep_acc,
                    "dei:EntityCommonStockSharesOutstanding",
                )
            )
            if annual:
                year = [x for x in qs if x.year == qt.year]
                eps = sum(x.net_income for x in year) / qt.shares
                facts.append(
                    (
                        c.cik,
                        "eps_diluted",
                        date(qt.year, 1, 1),
                        qt.end,
                        round(eps, 2),
                        "USD/shares",
                        "10-K",
                        "FY",
                        qt.report_filed,
                        rep_acc,
                        "us-gaap:EarningsPerShareDiluted",
                    )
                )
                items = _items(p, year, qt)
                statements.append(
                    (
                        c.cik,
                        "FY",
                        date(qt.year, 1, 1),
                        qt.end,
                        qt.year,
                        qt.report_filed,
                        rep_acc,
                        items,
                        _sources(items, rep_acc, qt.report_filed),
                    )
                )
            else:
                facts.append(
                    (
                        c.cik,
                        "eps_diluted",
                        qt.start,
                        qt.end,
                        round(qt.eps, 2),
                        "USD/shares",
                        "10-Q",
                        f"Q{qt.q}",
                        qt.report_filed,
                        rep_acc,
                        "us-gaap:EarningsPerShareDiluted",
                    )
                )
        if qs and qs[-1].q != 4 and len(qs) >= 4:
            last = qs[-1]
            acc = report_accession(last, p)
            items = _items(p, qs[-4:], last)
            statements.append(
                (
                    c.cik,
                    "TTM",
                    last.end - timedelta(days=364),
                    last.end,
                    last.year,
                    last.report_filed,
                    acc,
                    items,
                    _sources(items, acc, last.report_filed),
                )
            )
        peers = [j for j, q in enumerate(PROFILES) if q.company.sector == c.sector and j != i]
        sector_month = float(np.mean(month[peers]))
        summaries.append(
            (
                i + 1,
                today,
                px.days[-1],
                c.business
                + (" It is a fictional company: its prices, filings and figures are simulated."),
                summary(p, i, px, qs, sector_month),
                SUMMARY_MODEL,
            )
        )
    bench = [(BENCHMARK, d, float(px.index[t])) for t, d in enumerate(px.days)]
    return DemoData(
        through,
        securities,
        companies,
        daily,
        bench,
        actions,
        filings,
        facts,
        statements,
        summaries,
        picks(through, today),
    )
