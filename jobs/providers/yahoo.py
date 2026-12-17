"""Yahoo Finance via yfinance. The ONLY module that imports yfinance (see CLAUDE.md).

Yahoo's terms allow personal use only; this provider must be replaced before the site
is monetized (SPEC §2.3, §2.7).
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any, cast

import pandas as pd
import yfinance as yf  # type: ignore[import-untyped]

from jobs.providers import ACTION_COLUMNS, BAR_COLUMNS, PriceBatch, ProviderFundamentals

log = logging.getLogger(__name__)


def to_yahoo_symbol(ticker: str) -> str:
    """Our share-class dot becomes Yahoo's dash: BRK.B -> BRK-B. Indexes (^GSPC) pass through."""
    return ticker if ticker.startswith("^") else ticker.replace(".", "-")


def frames_from_download(raw: pd.DataFrame, by_yahoo: dict[str, str]) -> PriceBatch:
    """Turn yf.download(group_by='ticker', actions=True) output into a PriceBatch."""
    bars: list[pd.DataFrame] = []
    actions: list[pd.DataFrame] = []
    errors: dict[str, str] = {}
    multi = isinstance(raw.columns, pd.MultiIndex)
    for ysym, ours in by_yahoo.items():
        if multi:
            if ysym not in raw.columns.get_level_values(0):
                errors[ours] = "no data returned"
                continue
            sub: pd.DataFrame = cast(pd.DataFrame, raw[ysym])
        else:
            sub = raw
        sub = sub.dropna(subset=["Close"]) if "Close" in sub.columns else sub.iloc[0:0]
        if sub.empty:
            errors[ours] = "no data returned"
            continue
        dates = [ts.date() for ts in pd.to_datetime(sub.index)]
        bars.append(
            pd.DataFrame(
                {
                    "symbol": ours,
                    "session_date": dates,
                    "open": sub["Open"].to_numpy(),
                    "high": sub["High"].to_numpy(),
                    "low": sub["Low"].to_numpy(),
                    "close": sub["Close"].to_numpy(),
                    "volume": sub["Volume"].fillna(0).astype("int64").to_numpy(),
                }
            )
        )
        for col, kind in (("Stock Splits", "split"), ("Dividends", "dividend")):
            if col in sub:
                hits = sub[sub[col].fillna(0) > 0]
                if not hits.empty:
                    actions.append(
                        pd.DataFrame(
                            {
                                "symbol": ours,
                                "ex_date": [ts.date() for ts in pd.to_datetime(hits.index)],
                                "action": kind,
                                "value": hits[col].astype(float).to_numpy(),
                            }
                        )
                    )
    return PriceBatch(
        bars=pd.concat(bars, ignore_index=True) if bars else pd.DataFrame(columns=BAR_COLUMNS),
        actions=(
            pd.concat(actions, ignore_index=True)
            if actions
            else pd.DataFrame(columns=ACTION_COLUMNS)
        ),
        errors=errors,
    )


class YahooPriceProvider:
    name = "yahoo"

    def fetch(self, symbols: Sequence[str], start: date | None, end: date | None) -> PriceBatch:
        by_yahoo = {to_yahoo_symbol(s): s for s in symbols}
        kwargs: dict[str, Any] = dict(
            tickers=list(by_yahoo),
            auto_adjust=False,  # keep raw (split-adjusted only) OHLC; we adjust for dividends
            actions=True,
            group_by="ticker",
            progress=False,
            threads=False,  # gentle on Yahoo: one request at a time
            multi_level_index=True,
        )
        if start is None:
            kwargs["period"] = "max"
        else:
            kwargs["start"] = start.isoformat()
            if end is not None:
                kwargs["end"] = (end + timedelta(days=1)).isoformat()  # yfinance end is exclusive
        raw = yf.download(**kwargs)
        batch = frames_from_download(raw if raw is not None else pd.DataFrame(), by_yahoo)
        shared_errors = getattr(getattr(yf, "shared", None), "_ERRORS", {}) or {}
        for ysym, ours in by_yahoo.items():
            if ours in batch.errors and ysym in shared_errors:
                batch.errors[ours] = str(shared_errors[ysym])[:300]
        return batch


def _positive(v: Any) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x > 0 and x == x else None  # x == x: not NaN


def fundamentals_from_info(info: dict[str, Any]) -> ProviderFundamentals:
    """Market cap and 12-month EPS from yfinance's Ticker.info (SPEC §6.2).

    EPS is price / trailing P/E when Yahoo gives a P/E: that keeps it per share of this
    ticker and in its currency, also for ADRs, whose trailingEps may be in the home currency
    (financialCurrency). Without a P/E (losses), trailingEps is used only when both
    currencies match. Only USD quotes are used.
    """
    sector = info.get("sector") if isinstance(info.get("sector"), str) else None
    industry = info.get("industry") if isinstance(info.get("industry"), str) else None
    if info.get("currency") != "USD":
        return ProviderFundamentals(None, None, None, sector, industry)
    price = _positive(info.get("regularMarketPrice")) or _positive(info.get("currentPrice"))
    pe = _positive(info.get("trailingPE"))
    eps: float | None = None
    if pe is not None and price is not None:
        eps = price / pe
    elif info.get("financialCurrency") in (None, "USD"):
        try:
            raw = info.get("trailingEps")
            eps = float(raw) if raw is not None else None
        except (TypeError, ValueError):
            eps = None
    return ProviderFundamentals(price, _positive(info.get("marketCap")), eps, sector, industry)


class YahooFundamentalsProvider:
    name = "yahoo"

    def fetch(self, symbol: str) -> ProviderFundamentals:
        info = yf.Ticker(to_yahoo_symbol(symbol)).info or {}
        return fundamentals_from_info(dict(info))
