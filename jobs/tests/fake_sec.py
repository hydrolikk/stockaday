"""A fake data.sec.gov for tests: serves recorded fixtures through the real SecClient."""

from __future__ import annotations

import copy
import json
from collections.abc import Callable
from typing import Any

import httpx

from jobs.net import RateLimiter, SecClient
from jobs.tests.conftest import FIXTURES

USER_AGENT = "TickerOfTheDay-test test-contact@example.com"
CIKS = {"ko": 21344, "brk": 1067983, "tsm_20f": 1046179, "cnq_40f": 1017413}


def fixture(kind: str, name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((FIXTURES / "sec" / f"{kind}_{name}.json").read_text())
    return data


def filing_table(rows: list[dict[str, str]]) -> dict[str, list[str]]:
    """Column-oriented filings table, as in 'recent' and in older history pages."""
    cols = ["accessionNumber", "filingDate", "reportDate", "acceptanceDateTime", "form",
            "items", "primaryDocument"]  # fmt: skip
    return {c: [r.get(c, "") for r in rows] for c in cols}


def add_recent(payload: dict[str, Any], row: dict[str, str]) -> dict[str, Any]:
    """A copy of a submissions payload with one more (newest) filing."""
    p = copy.deepcopy(payload)
    recent = p["filings"]["recent"]
    for col, values in recent.items():
        values.insert(0, row.get(col, ""))
    return p


class FakeSec:
    """url -> payload (dict), HTTP status (int) or a callable returning either."""

    def __init__(self) -> None:
        self.routes: dict[str, Any] = {}
        self.requests: list[httpx.Request] = []
        self.now = 0.0
        self.times: list[float] = []

    def serve(self, url: str, body: Any) -> None:
        self.routes[url] = body

    def serve_company(self, name: str, cik: int | None = None) -> None:
        cik = cik or CIKS[name]
        self.serve(f"https://data.sec.gov/submissions/CIK{cik:010d}.json",
                   fixture("submissions", name))  # fmt: skip
        self.serve(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",
                   fixture("companyfacts", name))  # fmt: skip

    def _handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        self.times.append(self.now)
        body = self.routes.get(str(request.url), 404)
        if callable(body):
            body = body()
        if isinstance(body, int):
            return httpx.Response(body, json={})
        if isinstance(body, str):  # a document from www.sec.gov, such as a Form 4's XML
            return httpx.Response(200, text=body)
        return httpx.Response(200, json=body)

    def client(self) -> SecClient:
        """A real SecClient (headers, limiter, retries) on a fake clock and transport."""

        def sleep(s: float) -> None:
            self.now += s

        clock: Callable[[], float] = lambda: self.now  # noqa: E731
        return SecClient(
            user_agent=USER_AGENT,
            limiter=RateLimiter(5, clock=clock, sleep=sleep),
            transport=httpx.MockTransport(self._handle),
            waits=(2.0, 8.0),
        )

    def paths(self) -> list[str]:
        return [r.url.path for r in self.requests]
