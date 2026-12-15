"""An in-memory NewsProvider for tests: scripted articles, failures and a call log."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from jobs.providers import NewsArticle, ProviderAuthError


def article(when: str, headline: str, url: str | None = None, source: str = "Wire") -> NewsArticle:
    """`when` is an ISO timestamp with offset, e.g. '2026-06-15T15:59:00-04:00'."""
    ts = datetime.fromisoformat(when).astimezone(UTC)
    return NewsArticle(
        provider_id=url or headline,
        published_at=ts,
        headline=headline,
        source=source,
        url=url or f"https://news.example.com/{abs(hash((when, headline)))}",
    )


@dataclass
class FakeNewsProvider:
    articles: dict[str, list[NewsArticle]] = field(default_factory=dict)
    fail: dict[str, int] = field(default_factory=dict)  # ticker -> failures left (-1: always)
    auth_error: bool = False
    calls: list[tuple[str, date, date]] = field(default_factory=list)
    name: str = "fake"
    cap: int | None = None  # like Finnhub: return only the newest `cap` articles
    max_items: int | None = None  # what the job treats as a possibly cut-short response

    def fetch(self, symbol: str, start: date, end: date) -> list[NewsArticle]:
        self.calls.append((symbol, start, end))
        if self.auth_error:
            raise ProviderAuthError("bad key")
        left = self.fail.get(symbol, 0)
        if left:
            self.fail[symbol] = left - 1 if left > 0 else left
            raise RuntimeError(f"boom {symbol}")
        found = sorted(
            (
                a
                for a in self.articles.get(symbol, [])
                if start <= a.published_at.date() <= end  # provider dates (UTC here)
            ),
            key=lambda a: a.published_at,
            reverse=True,  # newest first, as Finnhub
        )
        return found if self.cap is None else found[: self.cap]
