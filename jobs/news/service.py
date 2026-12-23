"""The nightly news job (SPEC §2.4, §4).

1. **Nightly:** for every active stock, fetch from `fetched_through − 2 days` to today (a
   stock seen for the first time gets the last month). Stocks that failed last night go first.
2. **Backfill:** with the time left, walk each stock back one month at a time towards one
   year before today (Finnhub's free history), stocks featured today or later first.

A provider may return only the newest articles of a busy window (Finnhub stops at about 250).
A response that full is followed by a request for the older part, down to and including the
oldest day it reached, since that day's earliest articles (the ones the cap keeps) are missing.

Each article is placed on its trading session (§6.1). Per stock and session day, the same URL
or the same normalized headline is stored once, and at most 5 articles are kept: the earliest
published. Only headline, source, time and URL are stored, never text. A stock that fails is
recorded and retried the next night; the others carry on.
"""

from __future__ import annotations

import logging
import re
import time
import unicodedata
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any

import psycopg

from jobs.providers import NewsArticle, NewsProvider, ProviderAuthError
from jobs.sec.service import years_before
from jobs.sessions import SessionCalendar, load_calendar

log = logging.getLogger(__name__)

PER_DAY = 5
OVERLAP_DAYS = 2
CHUNK_DAYS = 31
BACKFILL_DAYS = 365
RETENTION_YEARS = 3


def headline_key(headline: str) -> str:
    """Lower case, accents and punctuation removed, spaces collapsed: 'Coca-Cola beats!' and
    'Coca Cola Beats' are the same story."""
    text = unicodedata.normalize("NFKD", headline)
    text = "".join(c for c in text if not unicodedata.combining(c)).casefold()
    return " ".join(re.sub(r"[\W_]+", " ", text).split())


@dataclass
class NewsConfig:
    tickers: Sequence[str] | None = None
    limit: int | None = None
    max_minutes: float = 120.0  # the whole run: nightly first, then backfill
    backfill: bool = True
    backfill_days: int = BACKFILL_DAYS
    chunk_days: int = CHUNK_DAYS


@dataclass
class NewsResult:
    stocks: int = 0
    nightly_ok: int = 0
    nightly_skipped: int = 0  # out of time; fetched next night
    failed: dict[str, str] = field(default_factory=dict)
    backfill_requests: int = 0
    backfill_stocks: int = 0
    backfill_completed: int = 0
    backfill_remaining: int = 0
    articles_received: int = 0
    articles_new: int = 0
    duplicates: int = 0
    over_cap: int = 0
    cut_short: int = 0  # full responses, followed by a request for the older part
    days_cut: list[str] = field(default_factory=list)  # 'KO 2026-06-16': one day was too busy
    replaced: int = 0
    seconds: float = 0.0

    def stats(self) -> dict[str, Any]:
        return {
            "stocks": self.stocks,
            "nightly_ok": self.nightly_ok,
            "nightly_skipped": self.nightly_skipped,
            "failed": dict(list(self.failed.items())[:50]),
            "failed_count": len(self.failed),
            "backfill_requests": self.backfill_requests,
            "backfill_stocks": self.backfill_stocks,
            "backfill_completed": self.backfill_completed,
            "backfill_remaining": self.backfill_remaining,
            "articles_received": self.articles_received,
            "articles_new": self.articles_new,
            "duplicates": self.duplicates,
            "over_cap": self.over_cap,
            "cut_short": self.cut_short,
            "days_cut": self.days_cut[:50],
            "re_placed": self.replaced,
            "seconds": round(self.seconds, 1),
        }


@dataclass
class Stock:
    id: int
    ticker: str
    backfilled_from: date | None
    fetched_through: date | None
    failures: int


# --- storing ---------------------------------------------------------------------------------


def _count(conn: psycopg.Connection[Any], sid: int) -> int:
    row = conn.execute("SELECT count(*) FROM news_articles WHERE security_id = %s", (sid,))
    return int(row.fetchone()[0])  # type: ignore[index]


def enforce_cap(conn: psycopg.Connection[Any], sid: int, days: Sequence[date]) -> int:
    """Keep the PER_DAY earliest-published articles on each of `days`; returns rows removed."""
    if not days:
        return 0
    return conn.execute(
        "DELETE FROM news_articles WHERE article_id IN ("
        " SELECT article_id FROM ("
        "  SELECT article_id, row_number() OVER ("
        "   PARTITION BY session_date ORDER BY published_at, article_id) AS rn"
        "  FROM news_articles WHERE security_id = %s AND session_date = ANY(%s)) r"
        " WHERE rn > %s)",
        (sid, list(days), PER_DAY),
    ).rowcount


def store(
    conn: psycopg.Connection[Any],
    sid: int,
    provider: str,
    articles: Sequence[NewsArticle],
    cal: SessionCalendar,
    result: NewsResult,
) -> None:
    """Insert new articles (duplicates by URL or headline are skipped), then apply the cap."""
    result.articles_received += len(articles)
    rows = [
        (
            sid,
            provider,
            a.provider_id,
            a.published_at,
            a.headline[:500],
            headline_key(a.headline),
            a.source[:200],
            a.url[:2000],
            cal.place(a.published_at),
        )
        for a in sorted(articles, key=lambda a: (a.published_at, a.provider_id or ""))
    ]
    before = _count(conn, sid)
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO news_articles (security_id, provider, provider_id, published_at,"
            " headline, headline_key, source, url, session_date)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            rows,
        )
    inserted = _count(conn, sid) - before
    capped = enforce_cap(conn, sid, sorted({r[8] for r in rows}))
    result.duplicates += len(rows) - inserted
    result.over_cap += capped
    result.articles_new += inserted - capped


def replace_provisional(conn: psycopg.Connection[Any], cal: SessionCalendar) -> int:
    """Re-place articles that were put on a weekday after the latest stored session (or whose
    session changed once that day's prices arrived). A re-placed article that duplicates one
    already on its new day is dropped."""
    if cal.latest is None:
        return 0
    since = datetime.combine(cal.latest, datetime.min.time(), UTC) - timedelta(days=7)
    rows = conn.execute(
        "SELECT article_id, security_id, published_at, session_date FROM news_articles"
        " WHERE session_date > %s OR published_at > %s",
        (cal.latest, since),
    ).fetchall()
    changed = 0
    touched: dict[int, set[date]] = {}
    for article_id, sid, ts, d in rows:
        new = cal.place(ts)
        if new == d:
            continue
        changed += 1
        touched.setdefault(sid, set()).add(new)
        conn.execute(
            "UPDATE news_articles a SET session_date = %s WHERE article_id = %s AND NOT EXISTS ("
            " SELECT 1 FROM news_articles b WHERE b.security_id = a.security_id"
            " AND b.session_date = %s AND b.headline_key = a.headline_key)",
            (new, article_id, new),
        )
        conn.execute(
            "DELETE FROM news_articles WHERE article_id = %s AND session_date = %s",
            (article_id, d),
        )
    for sid, days in touched.items():
        enforce_cap(conn, sid, sorted(days))
    return changed


# --- fetching --------------------------------------------------------------------------------


def _stocks(conn: psycopg.Connection[Any], cfg: NewsConfig) -> list[Stock]:
    sql = (
        "SELECT s.security_id, s.ticker, f.backfilled_from, f.fetched_through,"
        " coalesce(f.consecutive_failures, 0)"
        " FROM securities s LEFT JOIN news_fetch_status f USING (security_id)"
        " WHERE s.is_active"
    )
    params: list[Any] = []
    if cfg.tickers:
        sql += " AND s.ticker = ANY(%s)"
        params.append(list(cfg.tickers))
    # Last night's failures first, then new stocks, then those waiting longest: when a night
    # runs out of time, the stocks it left out come first in the next one.
    sql += (
        " ORDER BY coalesce(f.consecutive_failures, 0) > 0 DESC,"
        " f.fetched_through NULLS FIRST, s.ticker"
    )
    if cfg.limit:
        sql += " LIMIT %s"
        params.append(cfg.limit)
    return [Stock(*r) for r in conn.execute(sql, params).fetchall()]


def _windows(start: date, end: date, chunk: int) -> list[tuple[date, date]]:
    """start..end split into windows of at most `chunk` days, newest first."""
    out = []
    hi = end
    while hi >= start:
        lo = max(start, hi - timedelta(days=chunk - 1))
        out.append((lo, hi))
        hi = lo - timedelta(days=1)
    return out


def fetch_window(
    provider: NewsProvider, ticker: str, lo: date, hi: date, result: NewsResult
) -> Iterator[tuple[list[NewsArticle], date]]:
    """Fetch lo..hi, asking again for the older part while responses come back full. Yields
    each response with the day from which lo..hi is now complete (lo once it is done).

    Each request ends on the oldest day the previous one reached, so the next `hi` is always
    earlier and the loop ends. If one day alone fills a response, its oldest articles cannot be
    reached (the provider's dates are whole days): that day is logged and the walk goes on.
    """
    limit = provider.max_items
    while True:
        articles = provider.fetch(ticker, lo, hi)
        if limit is None or len(articles) < limit:
            yield articles, lo
            return
        oldest = min(a.published_at for a in articles).astimezone(UTC).date()
        if hi <= lo or oldest >= hi:
            # One day filled the whole response: its oldest articles are out of reach.
            log.warning(
                "%s: %d+ articles on %s; the oldest of that day are missing", ticker, limit, hi
            )
            result.days_cut.append(f"{ticker} {hi}")
            yield articles, hi
            if hi <= lo:
                return
            hi -= timedelta(days=1)
            continue
        result.cut_short += 1
        # Ask again down to the oldest day reached (it may be cut short too); lo at the least.
        hi = max(lo, oldest)
        yield articles, hi + timedelta(days=1)


def _set_status(
    conn: psycopg.Connection[Any],
    sid: int,
    *,
    backfilled_from: date | None,
    fetched_through: date | None,
    error: str | None,
) -> None:
    conn.execute(
        "INSERT INTO news_fetch_status AS f (security_id, backfilled_from, fetched_through,"
        " last_attempt_at, consecutive_failures, last_error)"
        " VALUES (%(sid)s, %(bf)s, %(ft)s, now(), %(fail)s, %(err)s)"
        " ON CONFLICT (security_id) DO UPDATE SET"
        " backfilled_from = coalesce(EXCLUDED.backfilled_from, f.backfilled_from),"
        " fetched_through = coalesce(EXCLUDED.fetched_through, f.fetched_through),"
        " last_attempt_at = now(),"
        " consecutive_failures = CASE WHEN %(err)s::text IS NULL THEN 0"
        "   ELSE f.consecutive_failures + 1 END,"
        " last_error = %(err)s",
        {
            "sid": sid,
            "bf": backfilled_from,
            "ft": fetched_through,
            "fail": 0 if error is None else 1,
            "err": None if error is None else error[:500],
        },
    )


def run(
    conn: psycopg.Connection[Any],
    provider: NewsProvider,
    cfg: NewsConfig,
    today: date,
    clock: Callable[[], float] = time.monotonic,
) -> NewsResult:
    started = clock()
    deadline = started + cfg.max_minutes * 60.0
    result = NewsResult()
    cal = load_calendar(conn)
    with conn.transaction():
        result.replaced = replace_provisional(conn, cal)
    stocks = _stocks(conn, cfg)
    result.stocks = len(stocks)

    # 1. Nightly: from fetched_through - 2 days (or the last month) to today.
    for i, st in enumerate(stocks):
        if clock() >= deadline:
            result.nightly_skipped = len(stocks) - i
            log.warning("out of time: %d stocks left for the next night", len(stocks) - i)
            break
        if st.fetched_through is None:
            start = today - timedelta(days=cfg.chunk_days - 1)
        else:
            start = min(today, st.fetched_through - timedelta(days=OVERLAP_DAYS))
        try:
            with conn.transaction():
                for lo, hi in _windows(start, today, cfg.chunk_days):
                    for articles, _ in fetch_window(provider, st.ticker, lo, hi, result):
                        store(conn, st.id, provider.name, articles, cal, result)
                bf = start if st.backfilled_from is None else min(st.backfilled_from, start)
                _set_status(conn, st.id, backfilled_from=bf, fetched_through=today, error=None)
            st.backfilled_from, st.fetched_through = bf, today
            result.nightly_ok += 1
        except Exception as exc:  # noqa: BLE001 - one stock must not stop the night
            log.warning("news for %s failed: %s", st.ticker, exc)
            result.failed[st.ticker] = f"{type(exc).__name__}: {exc}"[:300]
            with conn.transaction():
                _set_status(conn, st.id, backfilled_from=None, fetched_through=None, error=str(exc))
            if isinstance(exc, ProviderAuthError):
                raise  # every other stock would fail the same way

    # 2. Backfill towards one year back: featured stocks first, then the least backfilled.
    target = today - timedelta(days=cfg.backfill_days)
    featured = {
        r[0]
        for r in conn.execute(
            "SELECT security_id FROM stock_of_the_day WHERE pick_date >= %s", (today,)
        )
    }
    todo = [
        s
        for s in stocks
        if s.backfilled_from is not None
        and s.backfilled_from > target
        and s.ticker not in result.failed
    ]
    todo.sort(
        key=lambda s: (s.id not in featured, -(s.backfilled_from or target).toordinal(), s.ticker)
    )
    if cfg.backfill:
        for st in todo:
            if clock() >= deadline:
                break
            assert st.backfilled_from is not None
            result.backfill_stocks += 1
            try:
                # Progress is saved after every response, so a stock stopped by the time
                # budget, even in the middle of a window, resumes where it stopped.
                windows = _windows(target, st.backfilled_from - timedelta(days=1), cfg.chunk_days)
                for lo, hi in windows:
                    if clock() >= deadline:
                        break
                    for articles, complete_from in fetch_window(
                        provider, st.ticker, lo, hi, result
                    ):
                        result.backfill_requests += 1
                        with conn.transaction():
                            store(conn, st.id, provider.name, articles, cal, result)
                            _set_status(
                                conn,
                                st.id,
                                backfilled_from=complete_from,
                                fetched_through=None,
                                error=None,
                            )
                        st.backfilled_from = complete_from
                        if complete_from > lo and clock() >= deadline:
                            break
            except Exception as exc:  # noqa: BLE001
                log.warning("news backfill for %s failed: %s", st.ticker, exc)
                result.failed[st.ticker] = f"{type(exc).__name__}: {exc}"[:300]
                with conn.transaction():
                    _set_status(
                        conn, st.id, backfilled_from=None, fetched_through=None, error=str(exc)
                    )
                if isinstance(exc, ProviderAuthError):
                    raise
            if st.backfilled_from <= target:
                result.backfill_completed += 1
    result.backfill_remaining = sum(
        1 for s in stocks if s.backfilled_from is None or s.backfilled_from > target
    )
    result.seconds = clock() - started
    return result


def prune(conn: psycopg.Connection[Any], today: date) -> int:
    """Delete articles older than the retention window (weekly compact job)."""
    return conn.execute(
        "DELETE FROM news_articles WHERE published_at < %s", (years_before(today, RETENTION_YEARS),)
    ).rowcount
