"""Live smoke test against Finnhub (SPEC §7.4). Manual only: pytest jobs -m live.

Needs FINNHUB_API_KEY (or a proxy that adds the X-Finnhub-Token header)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from jobs.net import peak_rate
from jobs.providers.finnhub import FinnhubNewsProvider

pytestmark = pytest.mark.live


def test_ko_company_news_shape_and_rate() -> None:
    p = FinnhubNewsProvider()
    end = date.today()
    got = [p.fetch("KO", end - timedelta(days=6), end) for _ in range(3)]
    articles = got[0]
    assert articles, "no KO headlines in the last week"
    a = articles[0]
    assert a.headline and a.url.startswith("http") and a.published_at.tzinfo is not None
    assert peak_rate(p.request_times, window=60.0) <= 50
