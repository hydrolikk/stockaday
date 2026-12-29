"""The weekly risk and outlook job (SPEC §6.7): every model for every active stock, then the
factor percentiles across all of them, written to stock_scores.

Inputs are the stored statements (jobs.financials), key stats (jobs.stats), the beta from
analytics_latest (jobs.analytics) and prices. The Fama-French factors are the one thing it downloads
(refresh_factors); when that fails, the stored ones are used and every other model still runs.
"""

from __future__ import annotations

import json
import logging
import math
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import httpx
import numpy as np
import pandas as pd
import psycopg

from jobs import db
from jobs.analytics import metrics as am
from jobs.analytics.service import _frame
from jobs.providers import FACTOR_COLUMNS, FactorProvider
from jobs.scores import advanced as ad
from jobs.scores import dynamics as dy
from jobs.scores import models as sm
from jobs.scores import portfolio as pf
from jobs.scores import valuation as va
from jobs.stats.fundamentals import FactRow, quarterly_eps, split_factor

log = logging.getLogger(__name__)

# Calendar days of prices to load: three years of sessions, plus the months by which the
# Fama-French factors run late.
PRICE_DAYS = 1350
FACTOR_YEARS = 5  # of factor returns kept: as far back as the daily prices go
# The models that need prices only.
PRICE_MODELS = ("risk", "garch", "beta_path", "moves", "sortino", "calmar", "fama_french")
MIN_FACTOR_PARTS = 2  # a composite needs at least this many of its parts

FACTORS: dict[str, tuple[str, ...]] = {
    "value": ("earnings_yield", "sales_yield", "book_to_market", "fcf_yield"),
    "quality": ("gross_profitability", "roa", "cash_conversion", "low_leverage"),
    "momentum": ("momentum_12_1",),
    "low_volatility": ("low_vol",),
}


@dataclass
class ScoresResult:
    stocks: int = 0
    written: int = 0
    status: dict[str, Counter[str]] = field(default_factory=lambda: defaultdict(Counter))
    factors: str = "not fetched"  # how the factor download went
    factors_to: date | None = None  # the latest stored day
    seconds: float = 0.0

    def stats(self) -> dict[str, Any]:
        return {
            "stocks": self.stocks,
            "written": self.written,
            "status": {k: dict(v) for k, v in self.status.items()},
            "factors": self.factors,
            "factors_to": self.factors_to.isoformat() if self.factors_to else None,
            "seconds": round(self.seconds, 1),
        }


@dataclass
class Stock:
    sid: int
    ticker: str
    cik: int | None
    foreign: bool
    sic: int | None
    market_cap: float | None
    beta: float | None
    fy: list[tuple[int, date, dict[str, float], dict[str, Any]]] = field(default_factory=list)
    ttm: dict[str, float] | None = None
    ttm_end: date | None = None


def _int(x: Any) -> int | None:
    if x is None or (isinstance(x, float) and math.isnan(x)) or pd.isna(x):
        return None
    return int(float(str(x)))


def _float(x: Any) -> float | None:
    if x is None or pd.isna(x):
        return None
    f = float(x)
    return f if math.isfinite(f) else None


def load_stocks(conn: psycopg.Connection[Any]) -> dict[int, Stock]:
    rows = conn.execute(
        """
        SELECT s.security_id, s.ticker, s.cik, s.is_foreign_filer, c.sic_code, k.market_cap,
               (a.metrics -> 'volatility' ->> 'beta')::float
        FROM securities s
        LEFT JOIN sec_companies c ON c.cik = s.cik
        LEFT JOIN key_stats k ON k.security_id = s.security_id
        LEFT JOIN analytics_latest a ON a.security_id = s.security_id
        WHERE s.is_active
        """
    ).fetchall()
    stocks = {
        int(r[0]): Stock(int(r[0]), r[1], r[2], bool(r[3]), r[4], _float(r[5]), _float(r[6]))
        for r in rows
    }
    by_cik: dict[int, list[Stock]] = defaultdict(list)
    for s in stocks.values():
        if s.cik is not None and not s.foreign:
            by_cik[s.cik].append(s)
    for cik, kind, end, fy, items, sources in conn.execute(
        "SELECT cik, period_kind, period_end, fiscal_year, items, sources"
        " FROM financial_statements ORDER BY cik, period_end DESC"
    ):
        for s in by_cik.get(int(cik), []):
            values = {k: float(v) for k, v in items.items() if v is not None}
            if kind == "FY":
                s.fy.append((int(fy), end, values, sources))
            else:
                s.ttm, s.ttm_end = values, end
    return stocks


def _shares(
    items: dict[str, float], sources: dict[str, Any], splits: list[tuple[date, float]], latest: date
) -> float | None:
    count = items.get("shares")
    as_of = (sources.get("shares") or {}).get("as_of")
    if count is None or not as_of:
        return None
    return count * split_factor(splits, date.fromisoformat(as_of), latest)


def _is_financial(sic: int | None) -> bool:
    return sic is not None and 6000 <= sic <= 6799


def _is_manufacturer(sic: int | None) -> bool:
    return sic is not None and 2000 <= sic <= 3999


def fundamentals(
    s: Stock, splits: list[tuple[date, float]], latest: date
) -> tuple[dict[str, Any], dict[str, float]]:
    """The statement-based models and this stock's raw factor inputs."""
    out: dict[str, Any] = {}
    raw: dict[str, float] = {}
    if s.foreign:
        for k in ("altman", "piotroski", "beneish", "dcf", "trend"):
            out[k] = {"status": "foreign"}
        return out, raw
    if not s.fy:
        for k in ("altman", "piotroski", "beneish", "dcf", "trend"):
            out[k] = {"status": "missing"}
        return out, raw
    fys = s.fy[:4]
    fy0 = fys[0][2]
    fy1 = fys[1][2] if len(fys) > 1 else None
    fy2 = fys[2][2] if len(fys) > 2 else None
    financial = _is_financial(s.sic)
    out["period"] = {
        "fy0": fys[0][0],
        "fy0_end": fys[0][1].isoformat(),
        "ttm_end": s.ttm_end.isoformat() if s.ttm and s.ttm_end else None,
    }
    if financial:
        out["altman"] = {"status": "financial"}
        out["beneish"] = {"status": "financial"}
    else:
        out["altman"] = sm.altman(fy0, s.market_cap, manufacturer=_is_manufacturer(s.sic))
        out["beneish"] = sm.beneish(fy0, fy1)
    sh0 = _shares(fy0, fys[0][3], splits, latest)
    sh1 = _shares(fys[1][2], fys[1][3], splits, latest) if len(fys) > 1 else None
    out["piotroski"] = sm.piotroski(fy0, fy1, fy2, sh0, sh1)
    out["trend"] = sm.trend([(fy, items) for fy, _, items, _ in fys])

    # The latest twelve months for flows and the latest balance sheet: TTM if a 10-Q followed
    # the 10-K, else FY0.
    latest_items = s.ttm or fy0
    fcf = sm.free_cash_flow(latest_items)
    ev = sm.enterprise_value(s.market_cap, latest_items)
    out["dcf"] = {"status": "financial"} if financial else sm.reverse_dcf(fcf, ev, s.beta)

    mc = s.market_cap if s.market_cap and s.market_cap > 0 else None
    ta = latest_items.get("total_assets")
    ni, rev = latest_items.get("net_income"), latest_items.get("revenue")
    eq, gp = latest_items.get("equity"), latest_items.get("gross_profit")
    cfo, debt = latest_items.get("cfo"), latest_items.get("debt")
    if mc:
        if ni is not None:
            raw["earnings_yield"] = ni / mc
        if rev is not None:
            raw["sales_yield"] = rev / mc
        if eq is not None:
            raw["book_to_market"] = eq / mc
    if fcf is not None and ev and ev > 0:
        raw["fcf_yield"] = fcf / ev
    if ta and ta > 0:
        if gp is not None and not financial:
            raw["gross_profitability"] = gp / ta
        if ni is not None:
            raw["roa"] = ni / ta
        if cfo is not None and ni is not None:
            raw["cash_conversion"] = (cfo - ni) / ta
        raw["low_leverage"] = -(debt or 0.0) / ta
    return out, raw


def percentiles(raw: dict[int, dict[str, float]]) -> dict[int, dict[str, Any]]:
    """Each input ranked among all stocks that have it (0-100, higher = more of the factor),
    each factor the average of its parts' ranks, ranked again among all stocks."""
    frame = pd.DataFrame.from_dict(raw, orient="index")
    out: dict[int, dict[str, Any]] = {sid: {} for sid in raw}
    if frame.empty:
        return out
    ranks = frame.rank(pct=True) * 100
    composites: dict[str, pd.Series] = {}
    for factor, parts in FACTORS.items():
        cols = [c for c in parts if c in ranks.columns]
        if not cols:
            continue
        sub = ranks[cols]
        enough = sub.notna().sum(axis=1) >= min(MIN_FACTOR_PARTS, len(parts))
        composites[factor] = sub.mean(axis=1).where(enough)
    comp = pd.DataFrame(composites).rank(pct=True) * 100
    counts = comp.notna().sum()
    for sid in raw:
        for factor, parts in FACTORS.items():
            value = comp.at[sid, factor] if factor in comp.columns else math.nan
            if pd.isna(value):
                out[sid][factor] = {"status": "missing"}
                continue
            out[sid][factor] = {
                "status": "ok",
                "pct": round(float(str(value)), 1),
                "peers": int(counts[factor]),
                "parts": {
                    p: {
                        "value": round(float(str(frame.at[sid, p])), 5),
                        "pct": round(float(str(ranks.at[sid, p])), 1),
                    }
                    for p in parts
                    if p in frame.columns and not pd.isna(frame.at[sid, p])
                },
            }
    return out


def portfolios(
    conn: psycopg.Connection[Any],
    stocks: dict[int, Stock],
    returns: dict[int, pd.Series],
    scores: dict[int, dict[str, Any]],
) -> None:
    """Adds each stock's "portfolio" (jobs.scores.portfolio) to its doc: the pool of large
    stocks is built once, on the last three years of S&P 500 sessions."""
    sessions = [
        r[0]
        for r in conn.execute(
            "SELECT session_date FROM benchmark_prices ORDER BY session_date DESC LIMIT %s",
            (pf.WINDOW,),
        ).fetchall()
    ][::-1]
    pool = pf.build_pool(
        returns,
        sessions,
        {sid: s.market_cap for sid, s in stocks.items()},
        {sid: s.ticker for sid, s in stocks.items()},
        {sid: s.cik for sid, s in stocks.items()},
    )
    index = pd.DatetimeIndex(sessions)
    for sid, doc in scores.items():
        r = returns.get(sid)
        if r is None or len(pool.ids) <= pf.PARTNERS:
            doc["portfolio"] = {"status": "insufficient", "obs": 0 if r is None else len(r)}
            continue
        s = stocks[sid]
        try:
            doc["portfolio"] = pf.partners(
                sid, s.ticker, s.cik, r.reindex(index).to_numpy(float), pool
            )
        except np.linalg.LinAlgError:
            doc["portfolio"] = {"status": "insufficient", "obs": int(r.reindex(index).count())}


PE_YEARS = 5  # daily prices older than about 5 years are compacted into weekly rows


def pe_histories(
    conn: psycopg.Connection[Any],
    stocks: dict[int, Stock],
    splits: dict[int, list[tuple[date, float]]],
    latest: date,
) -> dict[int, dict[str, Any]]:
    """P/E against its own history for every active stock (valuation.pe_history), with the
    sector's median P/E today from key_stats."""
    multi = {
        sid
        for (sid,) in conn.execute(
            "SELECT security_id FROM (SELECT security_id, is_multi_class, cik,"
            " count(*) OVER (PARTITION BY cik) AS n FROM securities WHERE is_active) s"
            " WHERE is_multi_class OR (cik IS NOT NULL AND n > 1)"
        )
    }
    facts: dict[int, list[FactRow]] = defaultdict(list)
    for cik, *row in conn.execute(
        "SELECT cik, concept, period_start, period_end, value, form, filed, accession_no"
        " FROM fundamental_facts WHERE concept IN ('eps_diluted', 'eps_basic') AND cik IN"
        " (SELECT cik FROM securities WHERE is_active AND cik IS NOT NULL)"
    ):
        facts[cik].append(FactRow(*row))
    months: dict[int, list[tuple[date, float]]] = defaultdict(list)
    for sid, d, close in conn.execute(
        "SELECT DISTINCT ON (security_id, date_trunc('month', session_date))"
        " security_id, session_date, close FROM daily_prices"
        " WHERE session_date >= %s AND close > 0"
        " ORDER BY security_id, date_trunc('month', session_date), session_date DESC",
        (latest - timedelta(days=365 * PE_YEARS + 31),),
    ):
        months[sid].append((d, float(close)))
    sector_pe: dict[str, list[float]] = defaultdict(list)
    sector_of: dict[int, str] = {}
    for sid, sector, pe in conn.execute(
        "SELECT s.security_id, s.sector, k.pe_ttm FROM securities s"
        " LEFT JOIN key_stats k USING (security_id) WHERE s.is_active"
    ):
        if sector and sector != "Unclassified":
            sector_of[sid] = sector
            if pe is not None and pe > 0:
                sector_pe[sector].append(float(pe))

    out: dict[int, dict[str, Any]] = {}
    for sid, s in stocks.items():
        rows = months.get(sid, [])
        if s.foreign:
            out[sid] = {"status": "foreign"}
            continue
        if sid in multi:
            out[sid] = {"status": "multi_class"}
            continue
        if s.cik is None or not rows:
            out[sid] = {"status": "missing"}
            continue
        doc: dict[str, Any] = {"status": "missing"}
        for concept, basis in (("eps_diluted", "diluted"), ("eps_basic", "basic")):
            quarters = quarterly_eps(
                facts.get(s.cik, []), concept, sorted(splits.get(sid, [])), latest
            )
            if quarters:
                doc = va.pe_history(quarters, rows, rows[-1], basis)
                break
        sector = sector_of.get(sid)
        if sector and len(sector_pe[sector]) >= 5:
            doc["sector"] = sector
            doc["sector_median"] = round(float(np.median(sector_pe[sector])), 2)
        out[sid] = doc
    return out


def refresh_factors(conn: psycopg.Connection[Any], provider: FactorProvider) -> str:
    """Replaces factor_returns with the provider's latest years; says how it went. The library
    revises past days, so every row is written again. A failed download, or a file that ends
    before the stored days, leaves the table as it was."""
    try:
        with db.keep_awake(conn):
            frame = provider.fetch()
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("factor returns not updated: %s", exc)
        return f"failed: {exc}"
    last: date = frame.index[-1].date()
    stored = conn.execute("SELECT max(session_date) FROM factor_returns").fetchone()
    if stored and stored[0] and stored[0] > last:
        log.warning("factor returns not updated: they end on %s, ours on %s", last, stored[0])
        return f"failed: the file ends on {last}, before the stored days"
    recent = frame[frame.index >= pd.Timestamp(last - timedelta(days=FACTOR_YEARS * 366))]
    with conn.transaction():
        conn.execute("DELETE FROM factor_returns")
        with conn.cursor().copy(
            f"COPY factor_returns (session_date, {', '.join(FACTOR_COLUMNS)}) FROM STDIN"
        ) as cp:
            for day, values in zip(recent.index, recent[FACTOR_COLUMNS].to_numpy(), strict=True):
                cp.write_row((day.date(), *(float(v) for v in values)))
    return f"{len(recent)} days"


def load_factors(conn: psycopg.Connection[Any]) -> pd.DataFrame:
    rows = conn.execute(
        f"SELECT session_date, {', '.join(FACTOR_COLUMNS)} FROM factor_returns ORDER BY 1"
    ).fetchall()
    return pd.DataFrame(
        [r[1:] for r in rows], index=pd.DatetimeIndex([r[0] for r in rows]), columns=FACTOR_COLUMNS
    )


def run(
    conn: psycopg.Connection[Any], today: date, provider: FactorProvider | None = None
) -> ScoresResult:
    """Every model for every active stock. With a provider, the factors are updated first."""
    started = time.monotonic()
    result = ScoresResult()
    if provider is not None:
        result.factors = refresh_factors(conn, provider)
    factors = load_factors(conn)
    result.factors_to = None if factors.empty else factors.index[-1].date()
    stocks = load_stocks(conn)
    result.stocks = len(stocks)
    bench = conn.execute("SELECT max(session_date) FROM benchmark_prices").fetchone()
    if not bench or bench[0] is None:
        raise RuntimeError("no S&P 500 sessions in benchmark_prices: run jobs.prices first")
    latest: date = bench[0]
    since = latest - timedelta(days=PRICE_DAYS)
    prices = _frame(
        conn,
        "SELECT security_id, session_date, close FROM daily_prices"
        f" WHERE session_date >= '{since.isoformat()}' ORDER BY security_id, session_date",
        ["id", "d", "close"],
        ["d"],
    )
    actions = _frame(
        conn,
        "SELECT security_id, ex_date, action, value FROM corporate_actions",
        ["id", "d", "action", "value"],
        ["d"],
    )
    divs = {
        int(str(sid)): pd.Series(g["value"].to_numpy(float), index=pd.DatetimeIndex(g["d"]))
        for sid, g in actions[actions["action"] == "dividend"].groupby("id")
    }
    splits: dict[int, list[tuple[date, float]]] = defaultdict(list)
    for sid, d, v in actions[actions["action"] == "split"][["id", "d", "value"]].itertuples(
        index=False
    ):
        splits[int(str(sid))].append((pd.Timestamp(d).date(), float(v)))
    empty = pd.Series(dtype=float, index=pd.DatetimeIndex([]))
    bench_rows = conn.execute(
        "SELECT session_date, close FROM benchmark_prices WHERE symbol = '^GSPC'"
        " AND session_date >= %s ORDER BY session_date",
        (since,),
    ).fetchall()
    market = pd.Series(
        [float(c) for _, c in bench_rows], index=pd.DatetimeIndex([d for d, _ in bench_rows])
    ).pct_change()

    scores: dict[int, dict[str, Any]] = {}
    raw: dict[int, dict[str, float]] = {}
    returns: dict[int, pd.Series] = {}
    price_groups = {int(str(k)): g for k, g in prices.groupby("id", sort=False)}
    with db.keep_awake(conn):
        for sid, s in stocks.items():
            doc: dict[str, Any] = {"as_of": latest.isoformat()}
            inputs: dict[str, float] = {}
            g = price_groups.get(sid)
            if g is not None and len(g) > 1:
                close = pd.Series(g["close"].to_numpy(float), index=pd.DatetimeIndex(g["d"]))
                tr = am.total_return_index(close, divs.get(sid, empty))
                r = am.simple_returns(tr)
                returns[sid] = r
                doc["risk"] = sm.market_risk(r)
                doc["garch"] = dy.garch(r)
                doc["beta_path"] = dy.beta_path(r, market)
                doc["moves"] = dy.moves(r)
                doc["sortino"] = ad.sortino(r, market)
                doc["calmar"] = ad.calmar(r, market)
                doc["fama_french"] = ad.fama_french(r, factors)
                mom = sm.momentum(tr)
                if mom is not None:
                    inputs["momentum_12_1"] = mom
                if doc["risk"]["status"] == "ok":
                    inputs["low_vol"] = -float(doc["risk"]["sigma_1y"])
            else:
                for key in PRICE_MODELS:
                    doc[key] = {"status": "insufficient", "obs": 0}
            fund, fraw = fundamentals(s, sorted(splits.get(sid, [])), latest)
            doc.update(fund)
            inputs.update(fraw)
            scores[sid] = doc
            if inputs:
                raw[sid] = inputs

        ranked = percentiles(raw)
        for sid, doc in scores.items():
            doc["factors"] = ranked.get(sid) or {f: {"status": "missing"} for f in FACTORS}
        portfolios(conn, stocks, returns, scores)
        for sid, doc in pe_histories(conn, stocks, splits, latest).items():
            if sid in scores:
                scores[sid]["pe_history"] = doc
    for doc in scores.values():
        for key in (
            "altman",
            "piotroski",
            "beneish",
            *PRICE_MODELS,
            "dcf",
            "trend",
            "portfolio",
            "pe_history",
        ):
            result.status[key][doc.get(key, {}).get("status", "missing")] += 1

    with conn.transaction():
        conn.execute("DELETE FROM stock_scores WHERE security_id <> ALL(%s)", (list(scores),))
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO stock_scores (security_id, as_of_session, scores, updated_at)"
                " VALUES (%s, %s, %s, now())"
                " ON CONFLICT (security_id) DO UPDATE SET as_of_session = EXCLUDED.as_of_session,"
                " scores = EXCLUDED.scores, updated_at = now()",
                [(sid, latest, json.dumps(doc)) for sid, doc in scores.items()],
            )
    result.written = len(scores)
    result.seconds = time.monotonic() - started
    return result
