"""The analytics job (SPEC §6.3): metrics 1-5 for every active stock, and sector_index.

Everything is loaded once (COPY to CSV, then pandas), computed per stock in memory and
written back with COPY: about 3 million price rows for the whole universe.
"""

from __future__ import annotations

import io
import json
import math
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field, replace
from datetime import date
from typing import Any

import pandas as pd
import psycopg

from jobs.analytics import correlation as corr
from jobs.analytics import metrics as m
from jobs.analytics import trend as tm
from jobs.financials import metric as fm

NO_SECTOR = {None, "", "Unclassified"}
RECENT_SESSIONS = 60  # where thin sessions are looked for (well_covered)
THIN_SHARE = 0.5  # a session with prices for fewer than this share of the usual stocks is thin


@dataclass
class AnalyticsResult:
    stocks: int = 0
    written: int = 0
    without_prices: int = 0
    sectors: int = 0
    breadth_sessions: int = 0
    thin_sessions: list[str] = field(default_factory=list)  # left out: too few prices
    exclusions: list[tuple[str, str, float]] = field(default_factory=list)
    status: dict[str, Counter[str]] = field(default_factory=lambda: defaultdict(Counter))
    seconds: float = 0.0

    def stats(self) -> dict[str, Any]:
        return {
            "stocks": self.stocks,
            "written": self.written,
            "without_prices": self.without_prices,
            "sectors": self.sectors,
            "breadth_sessions": self.breadth_sessions,
            "thin_sessions": self.thin_sessions,
            "exclusions": len(self.exclusions),
            "exclusion_sample": self.exclusions[:20],
            "status": {k: dict(v) for k, v in self.status.items()},
            "seconds": round(self.seconds, 1),
        }


# --- loading --------------------------------------------------------------------------------


def _frame(
    conn: psycopg.Connection[Any], query: str, columns: list[str], dates: list[str]
) -> pd.DataFrame:
    buf = io.BytesIO()
    with conn.cursor().copy(f"COPY ({query}) TO STDOUT WITH (FORMAT csv)") as cp:
        for chunk in cp:
            buf.write(chunk)
    buf.seek(0)
    if not buf.getbuffer().nbytes:
        return pd.DataFrame(
            {c: pd.Series(dtype="datetime64[ns]" if c in dates else object) for c in columns}
        )
    return pd.read_csv(buf, names=columns, parse_dates=dates)


@dataclass
class Inputs:
    calendar: pd.DatetimeIndex
    market: pd.Series
    securities: pd.DataFrame
    prices: pd.DataFrame
    actions: pd.DataFrame
    filings: pd.DataFrame
    news: pd.DataFrame  # (id, d): sessions with at least one headline


def load(conn: psycopg.Connection[Any]) -> Inputs:
    bench = _frame(
        conn,
        "SELECT session_date, close FROM benchmark_prices"
        " WHERE symbol = '^GSPC' ORDER BY session_date",
        ["d", "close"],
        ["d"],
    )
    securities = _frame(
        conn,
        "SELECT security_id, ticker, sector, is_active, cik, is_foreign_filer FROM securities",
        ["id", "ticker", "sector", "active", "cik", "foreign"],
        [],
    )
    for col in ("active", "foreign"):
        securities[col] = securities[col].astype(str).eq("t")
    prices = _frame(
        conn,
        "SELECT security_id, session_date, close, volume FROM daily_prices"
        " ORDER BY security_id, session_date",
        ["id", "d", "close", "volume"],
        ["d"],
    )
    actions = _frame(
        conn,
        "SELECT security_id, ex_date, action, value FROM corporate_actions",
        ["id", "d", "action", "value"],
        ["d"],
    )
    filings = _frame(
        conn,
        "SELECT cik, session_date, is_earnings FROM filings"
        " WHERE NOT is_amendment AND session_date IS NOT NULL",
        ["cik", "d", "earnings"],
        ["d"],
    )
    filings["earnings"] = filings["earnings"].astype(str).eq("t")
    news = _frame(
        conn,
        "SELECT DISTINCT security_id, session_date FROM news_articles",
        ["id", "d"],
        ["d"],
    )
    calendar = pd.DatetimeIndex(bench["d"])
    return Inputs(
        calendar,
        pd.Series(bench["close"].to_numpy(float), index=calendar),
        securities,
        prices,
        actions,
        filings,
        news,
    )


def well_covered(inp: Inputs) -> tuple[Inputs, list[date]]:
    """Without the recent sessions for which most stocks have no price (SPEC §4.1: the provider
    can be days late), and which sessions those are. Everything is then computed as if the
    market had not opened that day; the job rewrites it all once the prices are there."""
    recent = inp.calendar[-RECENT_SESSIONS:]
    counts = inp.prices["d"].value_counts().reindex(recent, fill_value=0)
    thin = recent[counts.to_numpy() < THIN_SHARE * float(counts.median())]
    if len(thin) == 0:
        return inp, []
    calendar = inp.calendar.difference(thin)
    return (
        replace(
            inp,
            calendar=calendar,
            market=inp.market.loc[calendar],
            prices=inp.prices[~inp.prices["d"].isin(thin)],
        ),
        [pd.Timestamp(t).date() for t in thin],
    )


# --- output helpers -------------------------------------------------------------------------


def num(x: Any, digits: int = 6) -> float | None:
    """Rounded to `digits` significant digits; None for NaN/inf/None."""
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return float(f"{f:.{digits}g}") if math.isfinite(f) else None


def day(t: Any) -> str | None:
    return None if t is None or pd.isna(t) else pd.Timestamp(t).date().isoformat()


# --- per stock ------------------------------------------------------------------------------


@dataclass
class StockWork:
    sid: int
    ticker: str
    sector: str | None
    tr: pd.Series  # own dates
    metrics: dict[str, Any]
    series: dict[str, Any]
    ytd: float
    cik: int | None = None
    last_close: float | None = None
    return_12m: float = math.nan
    liquid: bool = False  # enough trading lately to be listed as another stock's peer


def _per_stock(
    inp: Inputs,
    sec: Any,
    g: pd.DataFrame,
    divs: pd.Series,
    events: pd.DataFrame,
    rm: pd.Series,
    y0: pd.Timestamp | None,
    today: date,
    sigma_market: float,
    news_days: set[pd.Timestamp],
) -> tuple[pd.Series, pd.Series, pd.Series, StockWork | None]:
    """Its returns, its total-return index, whether it was liquid on each session (§6.3), and
    its cards (None for a delisted stock)."""
    close = pd.Series(g["close"].to_numpy(float), index=pd.DatetimeIndex(g["d"]))
    volume = pd.Series(g["volume"].to_numpy(float), index=close.index)
    tr = m.total_return_index(close, divs)
    r = m.simple_returns(m.on_calendar(tr, inp.calendar))
    liquid = m.liquid(close, volume)
    if not sec.active:
        return r, tr, liquid, None
    latest = inp.calendar[-1]
    metrics: dict[str, Any] = {}
    series: dict[str, Any] = {}

    # 1. Earnings reaction
    if sec.foreign:
        metrics["earnings"] = {"status": "foreign"}
    elif pd.isna(sec.cik) or events.empty:
        metrics["earnings"] = {"status": "no_filings"}
    else:
        er = m.earnings_reaction(r, rm, list(events.loc[events["earnings"], "d"]), latest)
        metrics["earnings"] = {
            k: (num(er[k]) if k not in ("status", "n") else er[k])
            for k in (
                "status",
                "n",
                "mean_r",
                "mean_abs_r",
                "mean_ar",
                "mean_abs_ar",
                "share_up",
                "multiple",
                "normal_mean_abs_r",
            )
            if k in er
        }
        series["earnings"] = [[day(e.session), num(e.r), num(e.rm)] for e in er["events"]]

    # 2. Volatility and beta
    sigma, obs = m.annual_volatility(m.log_returns(r))
    b = m.beta(r, rm)
    metrics["volatility"] = {
        "status": "ok" if math.isfinite(sigma) else "insufficient",
        "obs": obs,
        "sigma": num(sigma),
        "sigma_market": num(sigma_market),
        "beta": num(b.beta),
        "rho": num(b.rho),
        "r2": num(b.r2),
        "beta_obs": b.obs,
    }

    # 3. Year to date (the sector part is filled in once every stock is done)
    status, ytd = m.ytd_return(tr, y0)
    if today.year > latest.year:
        status, ytd = "no_session_yet", math.nan
    metrics["ytd"] = {"status": status, "y0": day(y0), "stock": num(ytd)}

    # 4. Drawdown
    dd = m.drawdown(tr)
    if dd["status"] == "ok":
        metrics["drawdown"] = {
            "status": "ok",
            "from": day(dd["from"]),
            "max_dd": num(dd["max_dd"]),
            "peak": day(dd["peak"]),
            "trough": day(dd["trough"]),
            "recovery": day(dd["recovery"]),
            "current": num(dd["current"]),
        }
        weekly = m.weekly_last(dd["dd"])
        if weekly.index[-1] != dd["dd"].index[-1]:
            weekly = pd.concat([weekly, dd["dd"].iloc[-1:]])
        series["drawdown"] = [[day(t), num(v, 4)] for t, v in weekly.items()]
    else:
        metrics["drawdown"] = {"status": "no_data"}

    # 5. Volume spikes
    # A spike is explained by a filing or a headline on t or t-1 (§6.3).
    event_days = (set(events["d"]) if not events.empty else set()) | news_days
    vs = m.volume_spikes(m.on_calendar(volume, inp.calendar), event_days)
    metrics["volume"] = {
        "status": vs["status"],
        "sessions": vs["sessions"],
        "spikes": len(vs["spikes"]),
        "explained": vs.get("explained", 0),
        "share_explained": num(vs.get("share_explained")),
    }
    series["spikes"] = [[day(t), num(z, 4), int(v), int(why)] for t, z, v, why in vs["spikes"]]

    # 8. Where the price sits: the total-return index rescaled to end at the last close.
    pt = tm.price_trend(tr * (float(close.iloc[-1]) / float(tr.iloc[-1])) if len(tr) else tr)
    if pt["status"] == "ok":
        series["trend"] = [[t, num(p), num(a), num(b)] for t, p, a, b in pt.pop("series")]
        metrics["trend"] = {k: (num(v) if isinstance(v, float) else v) for k, v in pt.items()}
    else:
        metrics["trend"] = pt

    return (
        r,
        tr,
        liquid,
        StockWork(
            int(sec.id),
            str(sec.ticker),
            None if sec.sector in NO_SECTOR or pd.isna(sec.sector) else sec.sector,
            tr,
            metrics,
            series,
            ytd,
            None if pd.isna(sec.cik) else int(float(str(sec.cik))),
            float(close.iloc[-1]) if len(close) else None,
            float(pt["return_12m"]) if pt.get("return_12m") is not None else math.nan,
            bool(len(liquid) and liquid.iloc[-1]),
        ),
    )


# --- the run --------------------------------------------------------------------------------


def run(conn: psycopg.Connection[Any], today: date) -> AnalyticsResult:
    started = time.monotonic()
    result = AnalyticsResult()
    inp, thin = well_covered(load(conn))
    result.thin_sessions = [d.isoformat() for d in thin]
    if len(inp.calendar) < 2:
        raise RuntimeError("no S&P 500 sessions in benchmark_prices: run jobs.prices first")
    latest = inp.calendar[-1]
    rm = m.simple_returns(inp.market)
    sigma_market, _ = m.annual_volatility(m.log_returns(rm))
    y0 = m.year_start(inp.calendar, latest)

    divs = {
        sid: pd.Series(g["value"].to_numpy(float), index=pd.DatetimeIndex(g["d"]))
        for sid, g in inp.actions[inp.actions["action"] == "dividend"].groupby("id")
    }
    split_rows = inp.actions[inp.actions["action"] == "split"]
    splits = {
        (int(sid), pd.Timestamp(d))
        for sid, d in zip(split_rows["id"], split_rows["d"], strict=True)
    }
    by_cik = {int(float(str(c))): g for c, g in inp.filings.groupby("cik")}
    news_by_id: dict[int, set[pd.Timestamp]] = {
        int(str(k)): {pd.Timestamp(d) for d in g["d"]} for k, g in inp.news.groupby("id")
    }
    no_events = inp.filings.iloc[:0]
    empty_divs = pd.Series(dtype=float, index=pd.DatetimeIndex([]))
    securities = inp.securities.set_index("id", drop=False)
    result.stocks = int(securities["active"].sum())

    returns_by_sector: dict[str, dict[int, pd.Series]] = defaultdict(dict)
    active_returns: dict[int, pd.Series] = {}
    indexes: dict[int, pd.Series] = {}
    work: list[StockWork] = []
    priced: set[int] = set()
    for key, g in inp.prices.groupby("id", sort=False):
        sid = int(str(key))
        if sid not in securities.index:
            continue
        priced.add(sid)
        sec = securities.loc[sid]
        cik = sec["cik"]
        events = by_cik.get(int(float(str(cik))), no_events) if not pd.isna(cik) else no_events
        r, tr, liquid, w = _per_stock(
            inp,
            sec,
            g,
            divs.get(sid, empty_divs),
            events,
            rm,
            y0,
            today,
            sigma_market,
            news_by_id.get(sid, set()),
        )
        indexes[sid] = tr
        if not (pd.isna(sec.sector) or sec.sector in NO_SECTOR):
            returns_by_sector[str(sec.sector)][sid] = r.where(
                liquid.reindex(r.index, fill_value=False)
            )
        if w is not None:
            work.append(w)
            active_returns[sid] = r
    result.without_prices = int(
        securities.loc[securities["active"], "id"].map(lambda i: i not in priced).sum()
    )

    # Sector indices, then each stock's sector comparison.
    tickers = securities["ticker"].to_dict()
    levels: dict[str, pd.Series] = {}
    index_rows: list[tuple[str, date, float, int]] = []
    for sector, rets in sorted(returns_by_sector.items()):
        si = m.sector_index(rets, inp.calendar, splits)
        levels[sector] = si.level
        result.exclusions += [
            (tickers.get(sid, str(sid)), day(t) or "", round(x, 4)) for sid, t, x in si.exclusions
        ]
        index_rows += [
            (sector, pd.Timestamp(t).date(), float(v), int(n))
            for t, v, n in zip(
                si.level.index, si.level.to_numpy(float), si.n.to_numpy(), strict=True
            )
        ]
    result.sectors = len(levels)

    ytd_by_sector: dict[str, list[float]] = defaultdict(list)
    for w in work:
        if w.sector and math.isfinite(w.ytd):
            ytd_by_sector[w.sector].append(w.ytd)
    for w in work:
        _sector_part(w, levels.get(w.sector) if w.sector else None, y0, ytd_by_sector)

    # 8. The 12-month return's percentile among all active stocks, and the S&P 500's.
    _relative_strength(work, inp.market)
    # Market breadth over every stock with prices, delisted ones included (SPEC §6.9).
    breadth = tm.breadth(indexes, inp.calendar)
    result.breadth_sessions = len(breadth)

    # 7. Correlations with every other active stock that trades enough.
    _correlations(work, active_returns, securities, inp.calendar, rm)

    # 6. Financial ratios, then their sector medians.
    _financial_ratios(conn, work, securities, inp.actions, latest.date())

    for w in work:
        for card, values in w.metrics.items():
            result.status[card][values["status"]] += 1

    _write(conn, latest.date(), work, index_rows, breadth)
    result.written = len(work)
    result.seconds = time.monotonic() - started
    return result


def _relative_strength(work: list[StockWork], market: pd.Series) -> None:
    rets = [w.return_12m for w in work if math.isfinite(w.return_12m)]
    spx = (
        float(market.iloc[-1] / market.iloc[-tm.YEAR - 1] - 1.0)
        if len(market) > tm.YEAR
        else math.nan
    )
    for w in work:
        t = w.metrics.get("trend", {})
        if t.get("status") != "ok":
            continue
        t["sp500_12m"] = num(spx)
        if math.isfinite(w.return_12m):
            others = list(rets)
            others.remove(w.return_12m)
            pct, peers = m.percentile_rank(w.return_12m, others)
            t["rs_percentile"] = num(pct, 3)
            t["rs_peers"] = peers


def _correlations(
    work: list[StockWork],
    returns: dict[int, pd.Series],
    securities: pd.DataFrame,
    calendar: pd.DatetimeIndex,
    rm: pd.Series,
) -> None:
    frame = corr.window(returns, calendar)
    company = {
        int(str(sid)): int(float(str(c))) for sid, c in securities["cik"].items() if not pd.isna(c)
    }
    candidates = {w.sid for w in work if w.liquid and w.sid in frame.columns}
    raw = corr.peers(frame, company, candidates=candidates)
    adjusted = corr.peers(corr.market_residuals(frame, rm), company, candidates=candidates)
    tickers = securities["ticker"].to_dict()
    start = day(frame.index[0]) if len(frame.index) else None
    end = day(frame.index[-1]) if len(frame.index) else None

    def rows(ps: list[corr.Peer]) -> list[list[Any]]:
        return [[p.sid, tickers.get(p.sid), num(p.rho, 4), p.obs] for p in ps]

    for w in work:
        if w.sid not in raw:
            w.metrics["correlation"] = {"status": "insufficient", "min_obs": corr.MIN_OBS}
            continue
        hi, lo = raw[w.sid]
        a_hi, a_lo = adjusted.get(w.sid, ([], []))
        w.metrics["correlation"] = {
            "status": "ok",
            "start": start,
            "end": end,
            "stocks": len(candidates | {w.sid}),  # itself included
            "raw": {"most": rows(hi), "least": rows(lo)},
            "adjusted": {"most": rows(a_hi), "least": rows(a_lo)},
        }


def _financial_ratios(
    conn: psycopg.Connection[Any],
    work: list[StockWork],
    securities: pd.DataFrame,
    actions: pd.DataFrame,
    latest: date,
) -> None:
    statements: dict[int, list[fm.StatementRow]] = defaultdict(list)
    for cik, kind, end, fy, filed, items, sources in conn.execute(
        "SELECT cik, period_kind, period_end, fiscal_year, filed, items, sources"
        " FROM financial_statements"
    ):
        statements[cik].append(fm.StatementRow(kind, end, fy, filed, items, sources))
    multi = {
        sid
        for (sid,) in conn.execute(
            # As in jobs.stats: the universe's flag, or one CIK behind several active tickers.
            "SELECT security_id FROM (SELECT security_id, is_multi_class,"
            " count(*) OVER (PARTITION BY cik) AS n, cik FROM securities WHERE is_active) s"
            " WHERE is_multi_class OR (cik IS NOT NULL AND n > 1)"
        )
    }
    split_rows = actions[actions["action"] == "split"]
    splits: dict[int, list[tuple[date, float]]] = defaultdict(list)
    for sid, d, v in zip(split_rows["id"], split_rows["d"], split_rows["value"], strict=True):
        splits[int(sid)].append((pd.Timestamp(d).date(), float(v)))

    cards: dict[int, tuple[str | None, int | None, fm.RatiosCard]] = {}
    for w in work:
        c = fm.card(
            statements.get(w.cik, []) if w.cik is not None else [],
            foreign=bool(securities.loc[w.sid, "foreign"]),
            multi_class=w.sid in multi,
            splits=splits.get(w.sid, []),
            last_close=w.last_close,
            latest_session=latest,
        )
        cards[w.sid] = (w.sector, w.cik, c)
    medians = fm.sector_medians(cards)
    for w in work:
        c = cards[w.sid][2]
        if w.sid in medians:
            c.metrics["sector"] = medians[w.sid]
        w.metrics["ratios"] = c.metrics
        if c.series:
            w.series["ratios"] = c.series


def _sector_part(
    w: StockWork,
    level: pd.Series | None,
    y0: pd.Timestamp | None,
    ytd_by_sector: dict[str, list[float]],
) -> None:
    ytd = w.metrics["ytd"]
    ytd["sector"] = w.sector
    if ytd["status"] != "ok" or y0 is None:
        return
    base_stock = m.value_at(w.tr, y0)
    stock_line = w.tr.loc[w.tr.index >= y0] / base_stock * 100.0
    if level is None or level.loc[:y0].empty:
        ytd["sector_status"] = "no_sector" if level is None else "no_index"
        w.series["ytd"] = [[day(t), num(v, 5), None] for t, v in stock_line.items()]
        return
    base_sector = m.value_at(level, y0)
    sector_line = level.loc[level.index >= y0] / base_sector * 100.0
    sector_ytd = float(level.iloc[-1] / base_sector - 1.0)
    others = list(ytd_by_sector[w.sector or ""])
    others.remove(w.ytd)
    pct, peers = m.percentile_rank(w.ytd, others)
    ytd.update(
        sector_status="ok",
        sector_ytd=num(sector_ytd),
        diff_pp=num((w.ytd - sector_ytd) * 100.0),
        percentile=num(pct, 3),
        peers=peers,
    )
    both = pd.concat([stock_line.rename("s"), sector_line.rename("x")], axis=1)
    w.series["ytd"] = [[day(t), num(row.s, 5), num(row.x, 5)] for t, row in both.iterrows()]


def _write(
    conn: psycopg.Connection[Any],
    as_of: date,
    work: list[StockWork],
    index_rows: list[tuple[str, date, float, int]],
    breadth: pd.DataFrame,
) -> None:
    with conn.transaction():
        conn.execute(
            "DELETE FROM analytics_latest WHERE security_id = ANY(%s)", ([w.sid for w in work],)
        )
        with conn.cursor().copy(
            "COPY analytics_latest (security_id, as_of_session, metrics, series) FROM STDIN"
        ) as cp:
            for w in work:
                cp.write_row(
                    (
                        w.sid,
                        as_of,
                        json.dumps(w.metrics, allow_nan=False),
                        json.dumps(w.series, allow_nan=False),
                    )
                )
        conn.execute("DELETE FROM sector_index")
        with conn.cursor().copy(
            "COPY sector_index (sector, session_date, level, n_constituents) FROM STDIN"
        ) as cp:
            for row in index_rows:
                cp.write_row(row)
        if not breadth.empty:
            first = pd.Timestamp(breadth.index[0]).date()
            conn.execute("DELETE FROM market_breadth WHERE session_date >= %s", (first,))
            cols = list(breadth.columns)
            with conn.cursor().copy(
                f"COPY market_breadth (session_date, {', '.join(cols)}) FROM STDIN"
            ) as cp:
                for t, row in zip(breadth.index, breadth.itertuples(index=False), strict=True):
                    cp.write_row((pd.Timestamp(t).date(), *(int(x) for x in row)))
