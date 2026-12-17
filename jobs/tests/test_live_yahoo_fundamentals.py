"""Live smoke test of Yahoo fundamentals (SPEC §6.2). Manual only: pytest jobs -m live."""

from __future__ import annotations

import pytest

from jobs.providers.yahoo import YahooFundamentalsProvider

pytestmark = pytest.mark.live


@pytest.mark.parametrize("ticker", ["V", "BRK.B", "TSM"])
def test_market_cap_and_eps(ticker: str) -> None:
    f = YahooFundamentalsProvider().fetch(ticker)
    assert f.price and f.price > 0
    assert f.market_cap and f.market_cap > 1e10
    assert f.eps_ttm and 0 < f.eps_ttm < f.price
    assert f.sector and f.industry
