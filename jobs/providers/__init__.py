"""Data-provider interfaces. Jobs depend on these, never on a vendor library directly.

Swapping Yahoo for a licensed provider means writing one new class that satisfies
PriceProvider (SPEC §1 goal 5, §2.7).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Protocol

import pandas as pd

BAR_COLUMNS = ["symbol", "session_date", "open", "high", "low", "close", "volume"]
ACTION_COLUMNS = ["symbol", "ex_date", "action", "value"]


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
