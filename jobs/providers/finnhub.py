"""Finnhub company news. The ONLY module that talks to Finnhub (see CLAUDE.md).

Free tier: 1 year of history, 60 calls/minute, personal use (SPEC §2.4, §2.7). We stay at 50
calls/minute and retry 429 and 5xx responses with increasing waits. A response holds at most
about 250 articles, the newest; the news job asks again for the rest (`max_items`).

The API key goes in the X-Finnhub-Token header, never in the URL (URLs end up in logs). If
FINNHUB_API_KEY is not set, requests go without it: a proxy that adds the header (a "network
secret") then supplies it; otherwise Finnhub answers 401 and the job says what is missing.

Finnhub also answers 403 for a single stock it does not cover (seen live on 2026-12-29: KBR.V,
a when-issued share on its first day). A stock it surely covers then tells the two apart.
"""

from __future__ import annotations

import logging
import os
from datetime import UTC, date, datetime
from typing import Any

import httpx

from jobs.net import RETRY_WAITS, RateLimiter, get_with_retry
from jobs.providers import NewsArticle, ProviderAuthError

log = logging.getLogger(__name__)

BASE_URL = "https://finnhub.io/api/v1"
MAX_PER_MINUTE = 50  # Finnhub's free limit is 60
# /company-news returns at most about 250 articles, newest first, and silently drops the rest
# (seen live on 2026-12-14: KO's 31-day windows came back with 244-249 articles that covered
# only their last two weeks). The limit is not exact, so anything from 200 on counts as full.
FULL_RESPONSE = 200
COVERED = "AAPL"  # asked after a 403: if this is refused too, the key is the problem


class FinnhubAuthError(ProviderAuthError):
    pass


class FinnhubNotCoveredError(RuntimeError):
    """Finnhub refuses this one stock; the others are not affected."""


def parse_company_news(payload: Any) -> list[NewsArticle]:
    """Finnhub /company-news JSON -> articles. Keeps only headline, source, time, URL and id;
    the summary, image and other fields are dropped here, before anything is stored."""
    if not isinstance(payload, list):
        raise ValueError(f"unexpected company-news response: {type(payload).__name__}")
    out: list[NewsArticle] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        headline = str(item.get("headline") or "").strip()
        url = str(item.get("url") or "").strip()
        ts = item.get("datetime")
        if not headline or not url.startswith(("http://", "https://")) or not ts:
            continue
        raw_id = item.get("id")
        out.append(
            NewsArticle(
                provider_id=None if raw_id in (None, "") else str(raw_id),
                published_at=datetime.fromtimestamp(int(ts), UTC),
                headline=headline,
                source=str(item.get("source") or "").strip() or "Unknown",
                url=url,
            )
        )
    return out


class FinnhubNewsProvider:
    name = "finnhub"
    max_items: int | None = FULL_RESPONSE

    def __init__(
        self,
        api_key: str | None = None,
        client: httpx.Client | None = None,
        limiter: RateLimiter | None = None,
        transport: httpx.BaseTransport | None = None,
        waits: tuple[float, ...] = RETRY_WAITS,
    ) -> None:
        key = (api_key if api_key is not None else os.environ.get("FINNHUB_API_KEY", "")).strip()
        headers = {"User-Agent": "TickerOfTheDay data job"}
        if key:
            headers["X-Finnhub-Token"] = key
        self.client = client or httpx.Client(
            base_url=BASE_URL, headers=headers, timeout=30.0, transport=transport
        )
        self.limiter = limiter or RateLimiter(MAX_PER_MINUTE / 60.0)
        self.waits = waits
        self.request_times: list[float] = []  # limiter clock at each first attempt

    def fetch(self, symbol: str, start: date, end: date) -> list[NewsArticle]:
        try:
            resp = self._get(symbol, start, end)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 401 or (
                exc.response.status_code == 403 and self._refuses_all(end)
            ):
                raise FinnhubAuthError(
                    f"Finnhub refused the request (HTTP {exc.response.status_code}): set"
                    " FINNHUB_API_KEY in .env (see .env.example)"
                ) from exc
            if exc.response.status_code == 403:
                raise FinnhubNotCoveredError(f"Finnhub does not cover {symbol} (HTTP 403)") from exc
            raise
        return parse_company_news(resp.json())

    def _get(self, symbol: str, start: date, end: date) -> httpx.Response:
        self.request_times.append(self.limiter.wait())
        url = f"/company-news?symbol={symbol}&from={start.isoformat()}&to={end.isoformat()}"
        return get_with_retry(self.client, url, waits=self.waits, sleep=self.limiter.sleep)

    def _refuses_all(self, day: date) -> bool:
        """After a 403: is a stock Finnhub surely covers refused too?"""
        try:
            self._get(COVERED, day, day)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in (401, 403):
                return True
            raise
        return False
