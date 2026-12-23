"""Live smoke test of Yahoo's hourly stand-ins (SPEC §4.1). Manual only: pytest jobs -m live."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from jobs.providers.yahoo import YahooPriceProvider
from jobs.sessions import finished_trading_days

pytestmark = pytest.mark.live


def test_rebuilt_sessions_match_the_daily_history() -> None:
    days = finished_trading_days(datetime.now(UTC), 3)
    symbols = ["KO", "BRK.B", "AAPL", "^GSPC"]
    provider = YahooPriceProvider()
    built = provider.fetch_sessions(symbols, days)
    assert not built.errors and len(built.bars) == len(symbols) * len(days)
    daily = provider.fetch(symbols, days[0], days[-1]).bars
    both = built.bars.merge(daily, on=["symbol", "session_date"], suffixes=("", "_daily"))
    assert len(both) >= len(symbols)  # the daily history can lack one of the days
    for col, tolerance in (("open", 0.002), ("high", 0.002), ("low", 0.002), ("close", 0.002)):
        assert (both[col] / both[f"{col}_daily"] - 1).abs().max() < tolerance, col
