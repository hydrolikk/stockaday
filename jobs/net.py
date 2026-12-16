"""Shared HTTP helpers: retries with increasing waits, and a rate-limited SEC client."""

from __future__ import annotations

import random
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx

from jobs import config

RETRY_WAITS = (2.0, 8.0, 32.0)  # seconds, before attempts 2, 3, 4
RETRY_STATUS = {429, 500, 502, 503, 504}


def get_with_retry(
    client: httpx.Client,
    url: str,
    *,
    waits: tuple[float, ...] = RETRY_WAITS,
    sleep: Callable[[float], None] = time.sleep,
) -> httpx.Response:
    """GET url; retry network errors and 429/5xx after each wait in `waits` (plus jitter)."""
    last: Exception | None = None
    for attempt in range(len(waits) + 1):
        if attempt:
            sleep(waits[attempt - 1] * random.uniform(1.0, 1.25))
        try:
            resp = client.get(url)
        except httpx.TransportError as exc:
            last = exc
            continue
        if resp.status_code in RETRY_STATUS:
            last = httpx.HTTPStatusError(
                f"HTTP {resp.status_code}", request=resp.request, response=resp
            )
            continue
        resp.raise_for_status()
        return resp
    assert last is not None
    raise last


class RateLimiter:
    """Allows at most `per_second` calls per second across threads."""

    def __init__(
        self,
        per_second: float,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.interval = 1.0 / per_second
        self.clock = clock
        self.sleep = sleep
        self._next = 0.0
        self._lock = threading.Lock()

    def wait(self) -> float:
        """Block until a call is allowed; returns the clock reading at which it was allowed.

        The next slot is counted from the clock as read after waking, not from the planned
        time: sleep() can overshoot, and counting from the plan would then let the following
        call start less than one interval later (measured live: 6 calls in one second)."""
        with self._lock:
            now = self.clock()
            if now < self._next:
                self.sleep(self._next - now)
                now = max(self.clock(), self._next)
            self._next = now + self.interval
            return now


SEC_MAX_PER_SECOND = 5.0  # SEC's limit is 10; we stay at half


class SecClient:
    """The only way jobs talk to sec.gov / data.sec.gov."""

    def __init__(
        self,
        user_agent: str | None = None,
        client: httpx.Client | None = None,
        limiter: RateLimiter | None = None,
        transport: httpx.BaseTransport | None = None,
        waits: tuple[float, ...] = RETRY_WAITS,
    ) -> None:
        ua = user_agent or config.sec_user_agent()
        self.client = client or httpx.Client(
            headers={"User-Agent": ua, "Accept-Encoding": "gzip, deflate"},
            timeout=30.0,
            transport=transport,
        )
        self.limiter = limiter or RateLimiter(SEC_MAX_PER_SECOND)
        self.waits = waits
        self.request_times: list[float] = []  # limiter clock at each first attempt

    def get_json(self, url: str) -> Any:
        self.request_times.append(self.limiter.wait())
        return get_with_retry(self.client, url, waits=self.waits, sleep=self.limiter.sleep).json()

    def get_text(self, url: str) -> str:
        """A document from www.sec.gov, such as a 10-K's primary HTML file."""
        self.request_times.append(self.limiter.wait())
        return get_with_retry(self.client, url, waits=self.waits, sleep=self.limiter.sleep).text


def peak_rate(times: list[float], window: float = 1.0) -> int:
    """The most requests that started within any `window` seconds (half-open)."""
    ts = sorted(times)
    best, j = 0, 0
    for i, t in enumerate(ts):
        while ts[j] <= t - window + 1e-9:
            j += 1
        best = max(best, i - j + 1)
    return best


def public_client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": "TickerOfTheDay data job"}, timeout=60.0, follow_redirects=True
    )
