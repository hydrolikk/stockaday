"""Backfill and nightly price updates (SPEC §4.1).

backfill: full history for every active stock that needs it (new, or flagged after a split).
nightly:  recent days for every active stock, plus full history for up to
          MAX_FULL_PER_NIGHT flagged ones; a newly seen split triggers a full re-download.
"""

from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from datetime import time as dtime
from typing import Any
from zoneinfo import ZoneInfo

import pandas as pd
import psycopg

from jobs.net import RETRY_WAITS
from jobs.prices import store
from jobs.providers import PriceBatch, PriceProvider

log = logging.getLogger(__name__)

BENCHMARK = "^GSPC"
LOOKBACK_DAYS = 10  # re-fetch ~5 sessions to pick up late corrections
MAX_FULL_PER_NIGHT = 200
NEW_YORK = ZoneInfo("America/New_York")
SESSION_FINAL_AFTER = dtime(17, 0)  # NY time; the close is 16:00, plus a margin


def unfinished_session(now: datetime) -> date | None:
    """The New York date whose bar is still forming at `now` (UTC), if any.

    Running while the market is open (e.g. a backfill in the afternoon) would otherwise
    store a partial bar, with an open outside the day's high/low so far."""
    ny = now.astimezone(NEW_YORK)
    return ny.date() if ny.time() < SESSION_FINAL_AFTER else None


@dataclass
class FinishedSessionsOnly:
    """Wraps a provider and drops bars of the session that is still trading at `now`."""

    inner: PriceProvider
    now: datetime
    name: str = "finished-sessions"

    def fetch(self, symbols: Sequence[str], start: date | None, end: date | None) -> PriceBatch:
        batch = self.inner.fetch(symbols, start, end)
        day = unfinished_session(self.now)
        if day is not None and not batch.bars.empty:
            batch.bars = batch.bars[batch.bars["session_date"] != day]
        return batch


@dataclass
class RunConfig:
    mode: str  # 'backfill' | 'nightly'
    batch_size: int = 50
    pause: tuple[float, float] = (5.0, 10.0)
    waits: tuple[float, ...] = RETRY_WAITS
    tickers: Sequence[str] | None = None
    limit: int | None = None
    max_full: int | None = None  # None: no cap


@dataclass
class RunResult:
    requested: int = 0
    incremental_ok: int = 0
    full_ok: list[str] = field(default_factory=list)
    new_splits: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)
    rows_written: int = 0
    benchmark_rows: int = 0
    deferred_full: int = 0

    def stats(self) -> dict[str, Any]:
        return {
            "requested": self.requested,
            "incremental_ok": self.incremental_ok,
            "full_ok": len(self.full_ok),
            "new_splits": self.new_splits,
            "failed_count": len(self.failed),
            "failed": dict(list(self.failed.items())[:50]),
            "rows_written": self.rows_written,
            "benchmark_rows": self.benchmark_rows,
            "deferred_full": self.deferred_full,
        }


@dataclass
class Target:
    security_id: int
    ticker: str
    needs_full: bool
    last_success: date | None
    failures: int


def load_targets(conn: psycopg.Connection[Any], cfg: RunConfig) -> list[Target]:
    rows = conn.execute(
        "SELECT s.security_id, s.ticker, COALESCE(f.needs_full_refetch, true),"
        "       f.last_success_session, COALESCE(f.consecutive_failures, 0)"
        " FROM securities s LEFT JOIN price_fetch_status f USING (security_id)"
        " WHERE s.is_active"
        " ORDER BY COALESCE(f.consecutive_failures, 0) > 0 DESC,"  # last night's failures first
        "          COALESCE(f.needs_full_refetch, true) DESC, s.ticker"
    ).fetchall()
    targets = [Target(*r) for r in rows]
    if cfg.tickers:
        wanted = {t.upper() for t in cfg.tickers}
        targets = [t for t in targets if t.ticker in wanted]
    if cfg.limit is not None:
        targets = targets[: cfg.limit]
    return targets


def _merge(into: PriceBatch, batch: PriceBatch, symbols: set[str]) -> None:
    keep = batch.bars[batch.bars["symbol"].isin(symbols)]
    keep_a = batch.actions[batch.actions["symbol"].isin(symbols)]
    into.bars = pd.concat([into.bars, keep], ignore_index=True) if not keep.empty else into.bars
    into.actions = (
        pd.concat([into.actions, keep_a], ignore_index=True) if not keep_a.empty else into.actions
    )


def fetch_with_retry(
    provider: PriceProvider,
    symbols: Sequence[str],
    start: date | None,
    end: date | None,
    waits: tuple[float, ...],
    sleep: Callable[[float], None],
) -> PriceBatch:
    """Retry the still-failing symbols after each wait; then try survivors one by one."""
    out = PriceBatch()
    pending = list(symbols)
    errors: dict[str, str] = {}
    for attempt in range(len(waits) + 1):
        if attempt:
            sleep(waits[attempt - 1] * random.uniform(1.0, 1.25))
        try:
            batch = provider.fetch(pending, start, end)
        except Exception as exc:  # network errors, provider bugs: retry the whole subset
            errors = {s: f"{type(exc).__name__}: {exc}"[:300] for s in pending}
            continue
        ok = {s for s in pending if s not in batch.errors}
        _merge(out, batch, ok)
        errors = {s: batch.errors[s] for s in pending if s in batch.errors}
        pending = list(errors)
        if not pending:
            break
    if pending and len(symbols) > 1:
        for s in list(pending):
            try:
                single = provider.fetch([s], start, end)
            except Exception as exc:
                errors[s] = f"{type(exc).__name__}: {exc}"[:300]
                continue
            if s not in single.errors:
                _merge(out, single, {s})
                errors.pop(s)
    out.errors = errors
    return out


def _chunks(items: list[Target], size: int) -> list[list[Target]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def latest_session(conn: psycopg.Connection[Any]) -> date | None:
    row = conn.execute(
        "SELECT max(session_date) FROM benchmark_prices WHERE symbol = %s", (BENCHMARK,)
    ).fetchone()
    return row[0] if row else None


def update_benchmark(
    conn: psycopg.Connection[Any],
    provider: PriceProvider,
    today: date,
    cfg: RunConfig,
    sleep: Callable[[float], None],
) -> int:
    last = latest_session(conn)
    start = None if last is None else last - timedelta(days=LOOKBACK_DAYS)
    batch = fetch_with_retry(provider, [BENCHMARK], start, today, cfg.waits, sleep)
    if BENCHMARK in batch.errors:
        raise RuntimeError(f"benchmark {BENCHMARK} fetch failed: {batch.errors[BENCHMARK]}")
    with conn.transaction():
        return store.upsert_benchmark(conn, BENCHMARK, batch.bars)


def run(
    conn: psycopg.Connection[Any],
    provider: PriceProvider,
    cfg: RunConfig,
    today: date,
    sleep: Callable[[float], None] = time.sleep,
    now: datetime | None = None,
) -> RunResult:
    """`now` (UTC) decides which session is still trading; default: after `today`'s close."""
    if now is None:
        now = datetime.combine(today + timedelta(days=1), dtime(4, 0), tzinfo=UTC)
    provider = FinishedSessionsOnly(provider, now)
    result = RunResult()
    result.benchmark_rows = update_benchmark(conn, provider, today, cfg, sleep)
    cutoff = store.daily_cutoff(latest_session(conn) or today)

    targets = load_targets(conn, cfg)
    result.requested = len(targets)
    full = [t for t in targets if t.needs_full]
    incremental = [] if cfg.mode == "backfill" else [t for t in targets if not t.needs_full]
    if cfg.max_full is not None and len(full) > cfg.max_full:
        result.deferred_full = len(full) - cfg.max_full
        full = full[: cfg.max_full]

    first_batch = True

    def pause() -> None:
        nonlocal first_batch
        if not first_batch:
            sleep(random.uniform(*cfg.pause))
        first_batch = False

    def do_incremental(chunk: list[Target]) -> None:
        pause()
        known = [t.last_success for t in chunk if t.last_success]
        start = (min(known) if known else today) - timedelta(days=LOOKBACK_DAYS)
        batch = fetch_with_retry(
            provider, [t.ticker for t in chunk], start, today, cfg.waits, sleep
        )
        ids = {t.ticker: t.security_id for t in chunk}
        with conn.transaction():
            for t in chunk:
                if t.ticker in batch.errors:
                    store.record_failure(conn, t.security_id, batch.errors[t.ticker])
                    result.failed[t.ticker] = batch.errors[t.ticker]
                    continue
                acts = batch.actions[batch.actions["symbol"] == t.ticker]
                split_dates = set(acts[acts["action"] == "split"]["ex_date"])
                if split_dates - store.known_splits(conn, t.security_id):
                    # Every stored price is now on the old scale: re-download all of it.
                    store.flag_full_refetch(conn, t.security_id)
                    result.new_splits.append(t.ticker)
                    split_refetch.append(Target(t.security_id, t.ticker, True, t.last_success, 0))
                    continue
                bars = batch.bars[batch.bars["symbol"] == t.ticker]
                result.rows_written += store.upsert_bars(conn, ids, bars)
                store.upsert_actions(conn, ids, acts)
                store.record_success(conn, t.security_id, full=False)
                result.incremental_ok += 1

    def do_full(chunk: list[Target]) -> None:
        pause()
        batch = fetch_with_retry(provider, [t.ticker for t in chunk], None, today, cfg.waits, sleep)
        ids = {t.ticker: t.security_id for t in chunk}
        with conn.transaction():
            for t in chunk:
                if t.ticker in batch.errors:
                    store.record_failure(conn, t.security_id, batch.errors[t.ticker])
                    result.failed[t.ticker] = batch.errors[t.ticker]
                    continue
                store.clear_history(conn, t.security_id)
                bars = batch.bars[batch.bars["symbol"] == t.ticker]
                result.rows_written += store.load_full_history(conn, t.security_id, bars, cutoff)
                store.upsert_actions(conn, ids, batch.actions[batch.actions["symbol"] == t.ticker])
                store.record_success(conn, t.security_id, full=True)
                result.full_ok.append(t.ticker)
        log.info("full history: %d stocks done", len(result.full_ok))

    split_refetch: list[Target] = []
    retry_incr = [t for t in incremental if t.failures]
    retry_full = [t for t in full if t.failures]
    # 1. Last night's failures first, 2. everyone else's recent days, 3. full histories
    #    (new stocks, flagged stocks, and splits found in step 1 or 2).
    for chunk in _chunks(retry_incr, cfg.batch_size):
        do_incremental(chunk)
    for chunk in _chunks(retry_full, cfg.batch_size):
        do_full(chunk)
    for chunk in _chunks([t for t in incremental if not t.failures], cfg.batch_size):
        do_incremental(chunk)
    for chunk in _chunks([t for t in full if not t.failures] + split_refetch, cfg.batch_size):
        do_full(chunk)
    return result
