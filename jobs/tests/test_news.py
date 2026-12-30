"""News: Finnhub parsing and client (no network: httpx.MockTransport), and the news job end to
end on a throwaway database with a fake provider."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import psycopg
import pytest

from jobs.net import RateLimiter, peak_rate
from jobs.news.service import NewsConfig, headline_key, prune, run
from jobs.providers import ProviderAuthError
from jobs.providers.finnhub import (
    FinnhubAuthError,
    FinnhubNewsProvider,
    FinnhubNotCoveredError,
    parse_company_news,
)
from jobs.tests.conftest import FIXTURES
from jobs.tests.fake_news import FakeNewsProvider, article

# --- Finnhub parsing and client ---------------------------------------------------------------


def fixture_payload() -> Any:
    return json.loads((FIXTURES / "finnhub_company_news_synthetic.json").read_text())


def test_parse_keeps_only_headline_source_time_url_and_id() -> None:
    articles = parse_company_news(fixture_payload())
    assert [a.provider_id for a in articles] == ["9001", "9002", "9003"]  # 3 bad rows skipped
    first = articles[0]
    assert first.published_at == datetime(2025, 12, 11, 17, 15, tzinfo=UTC)
    assert first.headline == "Example Beverage Co. raises its dividend"
    assert first.source == "Example Wire"
    assert first.url == "https://news.example.com/a/9001"
    assert articles[2].source == "Unknown"
    assert set(vars(first)) == {"provider_id", "published_at", "headline", "source", "url"}
    with pytest.raises(ValueError):
        parse_company_news({"error": "x"})


def test_headline_key_matches_the_same_story() -> None:
    a, b = parse_company_news(fixture_payload())[:2]
    assert (
        headline_key(a.headline)
        == headline_key(b.headline)
        == ("example beverage co raises its dividend")
    )
    assert headline_key("Coca-Cola  beats — Café") == "coca cola beats cafe"


class Recorder:
    def __init__(self, responses: list[httpx.Response]) -> None:
        self.responses = responses
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.responses.pop(0)


def provider(rec: Recorder, key: str | None = "secret-key") -> FinnhubNewsProvider:
    slept: list[float] = []
    clock = iter(float(i) for i in range(10_000))
    return FinnhubNewsProvider(
        api_key=key,
        transport=httpx.MockTransport(rec),
        limiter=RateLimiter(50 / 60, clock=lambda: next(clock), sleep=slept.append),
        waits=(0.0, 0.0, 0.0),
    )


def test_client_sends_the_key_as_a_header_never_in_the_url() -> None:
    rec = Recorder([httpx.Response(200, json=fixture_payload())])
    got = provider(rec).fetch("BRK.B", date(2025, 12, 1), date(2025, 12, 31))
    assert len(got) == 3
    req = rec.requests[0]
    assert req.headers["X-Finnhub-Token"] == "secret-key"
    assert "secret-key" not in str(req.url)
    assert req.url.path == "/api/v1/company-news"
    assert dict(req.url.params) == {"symbol": "BRK.B", "from": "2025-12-01", "to": "2025-12-31"}


def test_without_a_key_no_token_header_is_sent() -> None:
    rec = Recorder([httpx.Response(200, json=[])])
    provider(rec, key="").fetch("KO", date(2025, 12, 1), date(2025, 12, 2))
    assert "X-Finnhub-Token" not in rec.requests[0].headers


def test_429_is_retried_then_succeeds() -> None:
    rec = Recorder(
        [
            httpx.Response(429, json={"error": "API limit reached"}),
            httpx.Response(503),
            httpx.Response(200, json=fixture_payload()),
        ]
    )
    p = provider(rec)
    assert len(p.fetch("KO", date(2025, 12, 1), date(2025, 12, 31))) == 3
    assert len(rec.requests) == 3
    assert len(p.request_times) == 1  # one logical request


def test_a_bad_key_is_an_auth_error() -> None:
    rec = Recorder([httpx.Response(401, json={"error": "Invalid API key"})])
    with pytest.raises(FinnhubAuthError, match="FINNHUB_API_KEY") as err:
        provider(rec).fetch("KO", date(2025, 12, 1), date(2025, 12, 2))
    assert isinstance(err.value, ProviderAuthError)


def test_a_403_is_about_one_stock_or_about_the_key() -> None:
    days = (date(2025, 12, 1), date(2025, 12, 2))
    refused = httpx.Response(403, json={"error": "You don't have access to this resource."})

    rec = Recorder([refused, httpx.Response(200, json=[])])
    p = provider(rec)
    with pytest.raises(FinnhubNotCoveredError, match=r"KBR\.V") as err:
        p.fetch("KBR.V", *days)
    assert not isinstance(err.value, ProviderAuthError)
    assert [r.url.params["symbol"] for r in rec.requests] == ["KBR.V", "AAPL"]
    assert len(p.request_times) == 2  # both count towards the 50 a minute

    for second in (refused, httpx.Response(401, json={"error": "Invalid API key"})):
        with pytest.raises(FinnhubAuthError):
            provider(Recorder([refused, second])).fetch("KO", *days)

    # Finnhub down at that moment says nothing about the key.
    with pytest.raises(httpx.HTTPStatusError):
        provider(Recorder([refused, httpx.Response(404)])).fetch("KO", *days)


def test_throttle_stays_at_50_per_minute() -> None:
    now = [0.0]

    def sleep(s: float) -> None:
        now[0] += s

    limiter = RateLimiter(50 / 60, clock=lambda: now[0], sleep=sleep)
    times = [limiter.wait() for _ in range(200)]
    assert peak_rate(times, window=60.0) == 50
    assert times[-1] == pytest.approx(199 * 1.2)


# --- the job -------------------------------------------------------------------------------

# Sessions: weekdays from 2025-12-01 to Wed 2026-06-17, except Fri 2026-06-19 is missing
# (a holiday in this calendar is tested separately).
SESSIONS = [
    date(2025, 1, 2) + timedelta(days=i)
    for i in range((date(2026, 6, 17) - date(2025, 1, 2)).days + 1)
]
SESSIONS = [d for d in SESSIONS if d.weekday() < 5]
TODAY = date(2026, 6, 17)


def seed(conn: psycopg.Connection[Any], tickers: tuple[str, ...] = ("KO", "PEP")) -> None:
    with conn.transaction():
        for i, t in enumerate(tickers, start=1):
            conn.execute(
                "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
                " VALUES (%s, %s, %s, %s)",
                (i, t, f"{t} Inc.", SESSIONS[0]),
            )
        with conn.cursor().copy("COPY benchmark_prices FROM STDIN") as cp:
            for d in SESSIONS:
                cp.write_row(("^GSPC", d, 5000.0))


def stored(conn: psycopg.Connection[Any], sid: int = 1) -> list[tuple[str, str]]:
    return [
        (str(d), h)
        for d, h in conn.execute(
            "SELECT session_date, headline FROM news_articles WHERE security_id = %s"
            " ORDER BY session_date, published_at",
            (sid,),
        )
    ]


def status(conn: psycopg.Connection[Any], sid: int = 1) -> tuple[Any, ...]:
    row = conn.execute(
        "SELECT backfilled_from, fetched_through, consecutive_failures, last_error"
        " FROM news_fetch_status WHERE security_id = %s",
        (sid,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def test_schema_stores_no_article_text(conn: psycopg.Connection[Any]) -> None:
    cols = {
        r[0]
        for r in conn.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'news_articles'"
        )
    }
    assert {"headline", "source", "url", "published_at", "session_date"} <= cols
    banned = ("body", "summary", "text", "content", "description", "snippet", "abstract")
    assert not [c for c in cols if any(b in c for b in banned)], cols


def test_placement_cap_and_duplicates(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    day = "2026-06-15"  # a Monday
    news = [
        article(f"{day}T15:59:00-04:00", "Before the close"),  # -> Mon
        article(f"{day}T16:00:00-04:00", "At the close"),  # -> Tue
        article("2026-06-13T11:00:00-04:00", "Saturday story"),  # -> Mon
        # Tuesday: 7 distinct stories; the 5 earliest are kept.
        *[article(f"2026-06-16T0{h}:00:00-04:00", f"Story {h}") for h in range(1, 8)],
        # Duplicates of 'Story 1': same URL, and same headline with other punctuation.
        article("2026-06-16T09:30:00-04:00", "Other title", url="dup-url"),
        article("2026-06-16T09:31:00-04:00", "Other title again", url="dup-url"),
        article("2026-06-16T09:45:00-04:00", "story 1!!"),
    ]
    fake = FakeNewsProvider({"KO": news})
    result = run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), TODAY)
    rows = stored(conn)
    assert rows[:2] == [("2026-06-15", "Saturday story"), ("2026-06-15", "Before the close")]
    tuesday = [h for d, h in rows if d == "2026-06-16"]
    # 'At the close' (16:00 Mon) is the earliest on Tuesday; then Story 1..4. Story 5-7 and
    # 'Other title' (09:30) are over the cap.
    assert tuesday == ["At the close", "Story 1", "Story 2", "Story 3", "Story 4"]
    assert result.articles_received == len(news)
    assert result.duplicates == 2  # 'Other title again' (URL), 'story 1!!' (headline)
    assert result.over_cap == 4  # Story 5, 6, 7 and 'Other title'
    assert result.articles_new == 7
    # First contact: the last month, so the backfill starts below that.
    assert status(conn)[:3] == (TODAY - timedelta(days=30), TODAY, 0)


def test_two_nights_overlap_without_duplicates(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    news = [article("2026-06-10T10:00:00-04:00", "Old"), article("2026-06-12T10:00:00-04:00", "A")]
    fake = FakeNewsProvider({"KO": news})
    run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), date(2026, 6, 12))
    news.append(article("2026-06-15T10:00:00-04:00", "B"))
    fake.calls.clear()
    second = run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), date(2026, 6, 15))
    assert fake.calls == [("KO", date(2026, 6, 10), date(2026, 6, 15))]  # fetched_through - 2
    assert second.articles_received == 3 and second.articles_new == 1
    assert second.duplicates == 2
    assert [h for _, h in stored(conn)] == ["Old", "A", "B"]
    assert status(conn)[1] == date(2026, 6, 15)


def test_backfill_walks_back_one_month_at_a_time(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    fake = FakeNewsProvider({"KO": [article("2025-07-01T10:00:00-04:00", "A year ago")]})
    result = run(conn, fake, NewsConfig(tickers=["KO"]), TODAY)
    ko = [c for c in fake.calls if c[0] == "KO"]
    assert ko[0] == ("KO", TODAY - timedelta(days=30), TODAY)  # nightly
    # Backfill windows: contiguous, newest first, 31 days at most, down to TODAY - 365.
    windows = ko[1:]
    assert windows[0][2] == TODAY - timedelta(days=31)
    assert windows[-1][1] == TODAY - timedelta(days=365)
    for (_, lo, _), (_, _, hi) in zip(windows, windows[1:], strict=False):
        assert hi == lo - timedelta(days=1)
    assert all((hi - lo).days <= 30 for _, lo, hi in windows)
    assert result.backfill_completed == 1 and result.backfill_remaining == 0
    assert stored(conn) == [("2025-07-01", "A year ago")]
    assert status(conn)[0] == TODAY - timedelta(days=365)

    fake.calls.clear()
    run(conn, fake, NewsConfig(tickers=["KO"]), TODAY)
    assert len(fake.calls) == 1  # nothing left to backfill


def test_backfill_stops_at_the_time_budget_featured_stock_first(
    conn: psycopg.Connection[Any],
) -> None:
    seed(conn, ("AAA", "BBB", "CCC"))
    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 3, 'random')", (TODAY,))
    fake = FakeNewsProvider()
    # Each fetch takes 1 minute on this clock; the budget is 6 minutes: 3 nightly fetches,
    # then 3 backfill windows, all for CCC (today's pick).
    calls = fake.calls
    result = run(
        conn,
        fake,
        NewsConfig(max_minutes=6),
        TODAY,
        clock=lambda: 60.0 * len(calls),
    )
    assert [c[0] for c in fake.calls] == ["AAA", "BBB", "CCC", "CCC", "CCC", "CCC"][: len(calls)]
    assert len(fake.calls) == 6
    assert result.backfill_stocks == 1 and result.backfill_requests == 3
    assert result.backfill_remaining == 3
    assert status(conn, 3)[0] == TODAY - timedelta(days=30 + 31 * 3)  # progress is kept

    # Out of time before the nightly part ends: the rest is counted and left for tomorrow.
    fake.calls.clear()
    short = run(conn, fake, NewsConfig(max_minutes=2), TODAY, clock=lambda: 60.0 * len(calls))
    assert short.nightly_ok == 2 and short.nightly_skipped == 1


def test_a_failing_stock_is_recorded_and_retried_first(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    fake = FakeNewsProvider({"PEP": [article("2026-06-16T10:00:00-04:00", "P")]}, fail={"KO": 1})
    result = run(conn, fake, NewsConfig(backfill=False), TODAY)
    assert list(result.failed) == ["KO"] and result.nightly_ok == 1
    assert status(conn, 1)[1:] == (None, 1, "boom KO")
    assert stored(conn, 2) == [("2026-06-16", "P")]

    fake.calls.clear()
    again = run(conn, fake, NewsConfig(backfill=False), TODAY)
    assert fake.calls[0][0] == "KO"  # last night's failure goes first
    assert again.failed == {}
    assert status(conn, 1)[1:] == (TODAY, 0, None)


def test_an_auth_error_stops_the_run(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    fake = FakeNewsProvider(auth_error=True)
    with pytest.raises(ProviderAuthError):
        run(conn, fake, NewsConfig(), TODAY)
    assert len(fake.calls) == 1


def test_a_stock_finnhub_refuses_does_not_stop_the_others(conn: psycopg.Connection[Any]) -> None:
    seed(conn, ("KBR.V", "KO", "PEP"))

    def answer(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403 if request.url.params["symbol"] == "KBR.V" else 200, json=[])

    for night in (1, 2):  # the second night starts with the first one's failure
        finnhub = FinnhubNewsProvider(
            api_key="k",
            transport=httpx.MockTransport(answer),
            limiter=RateLimiter(1000.0),
        )
        result = run(conn, finnhub, NewsConfig(backfill=False), TODAY)
        assert list(result.failed) == ["KBR.V"]
        assert result.nightly_ok == 2
        assert status(conn, 1)[1:] == (None, night, "Finnhub does not cover KBR.V (HTTP 403)")


def test_provisional_sessions_are_placed_again(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    # Thursday 18 Jun is after the latest stored session (Wed 17 Jun): placed provisionally on
    # Thursday. Then Thursday turns out to be a holiday (Friday's prices arrive, not
    # Thursday's): the article moves to Friday.
    fake = FakeNewsProvider({"KO": [article("2026-06-18T10:00:00-04:00", "Thursday news")]})
    run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), date(2026, 6, 18))
    assert stored(conn) == [("2026-06-18", "Thursday news")]
    conn.execute("INSERT INTO benchmark_prices VALUES ('^GSPC', '2026-06-19', 5000)")
    conn.commit()
    result = run(conn, FakeNewsProvider(), NewsConfig(tickers=["KO"], backfill=False), TODAY)
    assert result.replaced == 1
    assert stored(conn) == [("2026-06-19", "Thursday news")]


def test_prune_keeps_three_years(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    old = article("2023-06-16T10:00:00-04:00", "Too old")
    keep = article("2023-06-18T10:00:00-04:00", "Kept")
    fake = FakeNewsProvider({"KO": [old, keep]})
    run(conn, fake, NewsConfig(tickers=["KO"], backfill_days=1200), TODAY)
    assert len(stored(conn)) == 2
    assert prune(conn, TODAY) == 1
    assert [h for _, h in stored(conn)] == ["Kept"]


# --- responses cut short (Finnhub keeps only the newest ~250) --------------------------------


def busy(first: date, last: date, per_day: int = 3) -> list[Any]:
    """`per_day` articles on every weekday from first to last, in the morning (New York)."""
    out = []
    d = first
    while d <= last:
        if d.weekday() < 5:
            out += [article(f"{d}T{9 + i:02d}:00:00-04:00", f"{d} #{i}") for i in range(per_day)]
        d += timedelta(days=1)
    return out


def test_a_full_response_is_followed_by_its_older_part(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    news = busy(TODAY - timedelta(days=30), TODAY)  # 69 articles; a response holds 10
    fake = FakeNewsProvider({"KO": news}, cap=10, max_items=8)
    result = run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), TODAY)
    # Every article of the month is stored, not only the newest 10.
    assert sorted(h for _, h in stored(conn)) == sorted(a.headline for a in news)
    # Each request ends on the oldest day the previous one reached (asked again, since that
    # day's earliest articles were missing), until a response is no longer full.
    calls = list(fake.calls)
    assert calls[0] == ("KO", TODAY - timedelta(days=30), TODAY)
    for (_, lo, hi), (_, lo2, hi2) in zip(calls, calls[1:], strict=False):
        got = fake.fetch("KO", lo, hi)
        assert lo2 == lo and hi2 == min(a.published_at.date() for a in got) < hi
    assert result.cut_short == len(calls) - 1 >= 6
    assert result.days_cut == []
    assert status(conn)[:2] == (TODAY - timedelta(days=30), TODAY)


def test_a_day_busier_than_a_response_is_logged_and_passed(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    news = busy(date(2026, 6, 16), date(2026, 6, 16), per_day=12) + [
        article("2026-06-15T10:00:00-04:00", "Monday")
    ]
    fake = FakeNewsProvider({"KO": news}, cap=10, max_items=10)
    result = run(conn, fake, NewsConfig(tickers=["KO"], backfill=False), TODAY)
    start = TODAY - timedelta(days=30)
    assert fake.calls == [
        ("KO", start, TODAY),  # newest 10, all on the 16th
        ("KO", start, date(2026, 6, 16)),  # the 16th alone fills a response: give up on it
        ("KO", start, date(2026, 6, 15)),
    ]
    assert result.days_cut == ["KO 2026-06-16"] and result.cut_short == 1
    rows = stored(conn)
    assert ("2026-06-15", "Monday") in rows
    assert len([d for d, _ in rows if d == "2026-06-16"]) == 5


def test_backfill_saves_progress_inside_a_window_and_resumes(
    conn: psycopg.Connection[Any],
) -> None:
    seed(conn, ("KO",))
    news = busy(TODAY - timedelta(days=100), TODAY)
    fake = FakeNewsProvider({"KO": news}, cap=10, max_items=8)
    calls = fake.calls
    run(conn, fake, NewsConfig(backfill=False), TODAY)  # the last month
    month_start = status(conn)[0]

    # Each backfill request takes a minute and the budget is two: it runs out after the second
    # response, inside the first backfill window.
    calls.clear()
    run(
        conn,
        fake,
        NewsConfig(max_minutes=2),
        TODAY,
        clock=lambda: 60.0 * sum(1 for c in calls if c[2] < month_start),
    )
    assert sum(1 for c in calls if c[2] < month_start) == 2
    window_lo = month_start - timedelta(days=31)
    stopped = status(conn)[0]
    assert window_lo < stopped < month_start  # progress inside the window is kept
    # Everything from `stopped` on is stored.
    want = {a.headline for a in news if a.published_at.date() >= stopped}
    assert want <= {h for _, h in stored(conn)}

    # The next run picks up at `stopped` and finishes the year.
    calls.clear()
    result = run(conn, fake, NewsConfig(), TODAY)
    backfill_calls = [c for c in calls if c[2] < TODAY - timedelta(days=2)]
    assert backfill_calls[0][2] == stopped - timedelta(days=1)
    assert sorted(h for _, h in stored(conn)) == sorted(a.headline for a in news)
    assert result.backfill_completed == 1
    assert status(conn)[0] == TODAY - timedelta(days=365)


def test_stocks_a_short_night_left_out_come_first_in_the_next(
    conn: psycopg.Connection[Any],
) -> None:
    seed(conn, ("AA", "BB", "CC"))
    with conn.transaction():
        conn.execute(
            "INSERT INTO news_fetch_status (security_id, backfilled_from, fetched_through)"
            " VALUES (1, '2025-12-01', '2026-12-13'), (2, '2025-12-01', '2026-12-11')"
        )
    p = FakeNewsProvider()
    run(conn, p, NewsConfig(backfill=False), date(2026, 12, 14))
    assert [c[0] for c in p.calls] == ["CC", "BB", "AA"]  # new, then waiting longest
