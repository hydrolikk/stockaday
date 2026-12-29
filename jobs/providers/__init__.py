"""Data-provider interfaces. Jobs depend on these, never on a vendor library directly.

Swapping Yahoo for a licensed provider means writing one new class that satisfies
PriceProvider (SPEC §1 goal 5, §2.7).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Protocol

import pandas as pd

BAR_COLUMNS = ["symbol", "session_date", "open", "high", "low", "close", "volume"]
ACTION_COLUMNS = ["symbol", "ex_date", "action", "value"]
# Daily returns of the Fama-French factors, as fractions (table factor_returns).
FACTOR_COLUMNS = ["market", "size", "value", "profitability", "investment", "cash"]


def empty_bars() -> pd.DataFrame:
    return pd.DataFrame(columns=BAR_COLUMNS)


def empty_actions() -> pd.DataFrame:
    return pd.DataFrame(columns=ACTION_COLUMNS)


@dataclass
class PriceBatch:
    """Result of one fetch. Symbols are our tickers (e.g. 'BRK.B'), dates are session dates.

    bars:    BAR_COLUMNS; OHLC split-adjusted, NOT dividend-adjusted; one row per session.
    actions: ACTION_COLUMNS; action is 'split' (value = ratio, 2.0 for 2-for-1) or
             'dividend' (value = cash per share, split-adjusted).
    errors:  symbol -> reason, for every requested symbol that returned no bars.
    """

    bars: pd.DataFrame = field(default_factory=empty_bars)
    actions: pd.DataFrame = field(default_factory=empty_actions)
    errors: dict[str, str] = field(default_factory=dict)


class PriceProvider(Protocol):
    name: str

    def fetch(self, symbols: Sequence[str], start: date | None, end: date | None) -> PriceBatch:
        """Daily bars and actions for start..end inclusive; start=None means full history."""
        ...

    def fetch_sessions(self, symbols: Sequence[str], days: Sequence[date]) -> PriceBatch:
        """Bars of a few recent finished sessions from another source than the daily history,
        for when that has none yet. The close is the provider's own for the latest two sessions;
        a volume may be too low. Stand-ins until fetch() has the day. No actions."""
        ...


@dataclass(frozen=True)
class NewsArticle:
    """One headline. Never the article's text or summary (CLAUDE.md, SPEC §2.4)."""

    provider_id: str | None
    published_at: datetime  # time-zone aware, UTC
    headline: str
    source: str
    url: str


@dataclass(frozen=True)
class ProviderFundamentals:
    """Market cap and 12-month EPS as a price provider reports them (SPEC §6.2).

    price:      the provider's price when it reported these, in USD.
    market_cap: every share class, as the provider counts them, in USD.
    eps_ttm:    per share of this ticker (per ADR for an ADR), in USD.
    """

    price: float | None
    market_cap: float | None
    eps_ttm: float | None
    sector: str | None = None  # the provider's own classification (Yahoo: Morningstar's)
    industry: str | None = None


class FundamentalsProvider(Protocol):
    name: str

    def fetch(self, symbol: str) -> ProviderFundamentals:
        """Fundamentals for `symbol` (our ticker, e.g. 'BRK.B'). Raises on failure."""
        ...


class ProviderAuthError(RuntimeError):
    """The provider refused our credentials: every further request would fail the same way."""


class NewsProvider(Protocol):
    name: str
    # A response with this many articles or more may have been cut short: the provider keeps
    # the newest and drops the oldest. The news job then asks again for the older part.
    # None: the provider never cuts a response.
    max_items: int | None

    def fetch(self, symbol: str, start: date, end: date) -> list[NewsArticle]:
        """Headlines about `symbol` (our ticker, e.g. 'BRK.B') published start..end inclusive
        (provider's dates). Raises on failure after the provider's own retries."""
        ...


class FactorProvider(Protocol):
    name: str

    def fetch(self) -> pd.DataFrame:
        """Every day of the five factors: FACTOR_COLUMNS, indexed by session date, oldest first."""
        ...
