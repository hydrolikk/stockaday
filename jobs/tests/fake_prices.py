"""An in-memory PriceProvider for tests: synthetic history, scripted failures, call log."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

import numpy as np
import pandas as pd

from jobs.providers import ACTION_COLUMNS, BAR_COLUMNS, PriceBatch


def synthetic_bars(
    symbol: str, start: str, end: str, base: float = 100.0, volume: int = 1_000_000
) -> pd.DataFrame:
    days = pd.bdate_range(start, end)
    close = base * (1 + 0.001 * np.arange(len(days)))
    return pd.DataFrame(
        {
            "symbol": symbol,
            "session_date": [d.date() for d in days],
            "open": close * 0.995,
            "high": close * 1.01,
            "low": close * 0.99,
            "close": close,
            "volume": volume,
        }
    )


@dataclass
class Call:
    symbols: list[str]
    start: date | None
    end: date | None


@dataclass
class FakePriceProvider:
    bars: dict[str, pd.DataFrame] = field(default_factory=dict)
    actions: dict[str, pd.DataFrame] = field(default_factory=dict)
    fail_times: dict[str, int] = field(default_factory=dict)  # symbol -> failures left (-1: always)
    raise_times: int = 0  # whole-call exceptions left
    empty_days: set[date] = field(default_factory=set)  # days the daily history lacks
    hourly: dict[str, pd.DataFrame] = field(default_factory=dict)  # what fetch_sessions knows
    session_calls: list[tuple[list[str], list[date]]] = field(default_factory=list)
    calls: list[Call] = field(default_factory=list)
    name: str = "fake"

    def add(self, symbol: str, start: str, end: str, base: float = 100.0) -> None:
        self.bars[symbol] = synthetic_bars(symbol, start, end, base)

    def add_action(self, symbol: str, ex_date: date, action: str, value: float) -> None:
        row = pd.DataFrame(
            [{"symbol": symbol, "ex_date": ex_date, "action": action, "value": value}]
        )
        self.actions[symbol] = pd.concat(
            [self.actions.get(symbol, pd.DataFrame(columns=ACTION_COLUMNS)), row], ignore_index=True
        )

    def fetch(self, symbols: Sequence[str], start: date | None, end: date | None) -> PriceBatch:
        self.calls.append(Call(list(symbols), start, end))
        if self.raise_times:
            self.raise_times -= 1
            raise ConnectionError("simulated network failure")
        bars, acts, errors = [], [], {}
        for s in symbols:
            left = self.fail_times.get(s, 0)
            if left:
                self.fail_times[s] = left - 1 if left > 0 else -1
                errors[s] = "simulated: no data"
                continue
            b = self.bars.get(s)
            if b is None:
                errors[s] = "unknown symbol"
                continue
            lo, hi = start or date.min, end or date.max
            b = b[(b["session_date"] >= lo) & (b["session_date"] <= hi)]
            b = b[~b["session_date"].isin(self.empty_days)]
            if b.empty:
                errors[s] = "no data in range"
                continue
            bars.append(b)
            a = self.actions.get(s)
            if a is not None:
                acts.append(a[(a["ex_date"] >= lo) & (a["ex_date"] <= hi)])
        return PriceBatch(
            bars=pd.concat(bars, ignore_index=True) if bars else pd.DataFrame(columns=BAR_COLUMNS),
            actions=(
                pd.concat(acts, ignore_index=True) if acts else pd.DataFrame(columns=ACTION_COLUMNS)
            ),
            errors=errors,
        )

    def fetch_sessions(self, symbols: Sequence[str], days: Sequence[date]) -> PriceBatch:
        self.session_calls.append((list(symbols), list(days)))
        found = [
            b[b["session_date"].isin(list(days))]
            for b in (self.hourly.get(s) for s in symbols)
            if b is not None
        ]
        bars = pd.concat(found, ignore_index=True) if found else pd.DataFrame(columns=BAR_COLUMNS)
        return PriceBatch(
            bars=bars,
            errors={s: "no hourly prices" for s in symbols if s not in set(bars["symbol"])},
        )
