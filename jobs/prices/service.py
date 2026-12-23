"""Backfill and nightly price updates (SPEC §4.1).

backfill: full history for every active stock that needs it (new, or flagged after a split).
nightly:  recent days for every active stock, plus full history for up to
          MAX_FULL_PER_NIGHT flagged ones; a newly seen split triggers a full re-download.
          Then, on nights when the daily history still lacks a finished session for many stocks
          (Yahoo sends an empty row, sometimes for a day or more), that session is rebuilt from
          hourly prices (fill_gaps). The next nights fetch it again and overwrite it.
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

import pandas as pd
import psycopg

from jobs.net import RETRY_WAITS
from jobs.prices import store
from jobs.providers import PriceBatch, PriceProvider
from jobs.sessions import NEW_YORK, SESSION_FINAL_AFTER, finished_trading_days

log = logging.getLogger(__name__)

BENCHMARK = "^GSPC"
LOOKBACK_DAYS = 10  # re-fetch ~5 sessions to pick up late corrections
MAX_FULL_PER_NIGHT = 1000  # room for a night of new listings (jobs.nightly) and any splits
MAX_DEAD_BATCHES = 3  # whole batches refused in a row: the provider is down, stop asking
GAP_SESSIONS = 3  # how many of the latest sessions are checked for missing prices
GAP_SHARE = 0.01  # rebuild a session that more than this share of the stocks lack
GAP_MAX_MOVE = 0.4  # a rebuilt close further than this from the last one is left out
GAP_PAUSE = 0.2  # of the usual pause between batches: these are small requests
GAP_MAX_SECONDS = 60 * 60  # about 6,000 stocks; the night has other steps to do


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

    def fetch_sessions(self, symbols: Sequence[str], days: Sequence[date]) -> PriceBatch:
        return self.inner.fetch_sessions(symbols, days)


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
    not_tried: int = 0  # left for the next night: the provider stopped answering
    rebuilt: dict[str, int] = field(default_factory=dict)  # session -> stocks (fill_gaps)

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
            "not_tried": self.not_tried,
            "rebuilt": self.rebuilt,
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


def fill_gaps(
    conn: psycopg.Connection[Any],
    provider: PriceProvider,
    targets: Sequence[Target],
    cfg: RunConfig,
    now: datetime,
    sleep: Callable[[float], None],
    clock: Callable[[], float] = time.monotonic,
) -> dict[str, int]:
    """Rebuild recent finished sessions the daily history lacks. Returns session -> stocks."""
    days = finished_trading_days(now, GAP_SESSIONS)
    stored = {
        r[0]
        for r in conn.execute(
            "SELECT session_date FROM benchmark_prices WHERE symbol = %s"
            " AND session_date = ANY(%s)",
            (BENCHMARK, days),
        )
    }
    if len(stored) < len(days):
        lacking = [d for d in days if d not in stored]
        try:
            index = provider.fetch_sessions([BENCHMARK], lacking).bars
        except Exception as exc:
            log.warning("%s: could not rebuild %s (%s)", BENCHMARK, lacking, exc)
        else:
            with conn.transaction():
                store.upsert_benchmark(conn, BENCHMARK, index)
            stored |= set(index["session_date"])
    # Without an index level there was no session: a one-off closing the calendar can't know.
    days = [d for d in days if d in stored]

    tickers = {t.security_id: t.ticker for t in targets}
    before: dict[tuple[str, date], float] = {}
    per_day: dict[date, int] = {}
    for sid, day, close in store.missing_sessions(conn, tickers, days):
        before[(tickers[sid], day)] = float(close)
        per_day[day] = per_day.get(day, 0) + 1
    gaps = [d for d, n in sorted(per_day.items()) if n > len(tickers) * GAP_SHARE]
    todo = [t for t in targets if any((t.ticker, d) in before for d in gaps)]
    rebuilt: dict[str, int] = {}
    if not todo:
        return rebuilt
    log.warning("no daily prices for %s: rebuilding %d stocks", gaps, len(todo))

    dead_batches = 0
    started = clock()
    for i, chunk in enumerate(_chunks(todo, cfg.batch_size)):
        if dead_batches >= MAX_DEAD_BATCHES or clock() - started > GAP_MAX_SECONDS:
            log.warning("rebuilding stopped after %d of %d stocks", i * cfg.batch_size, len(todo))
            break
        if i:
            sleep(random.uniform(*cfg.pause) * GAP_PAUSE)
        try:
            bars = provider.fetch_sessions([t.ticker for t in chunk], gaps).bars
        except Exception as exc:
            log.warning("rebuilding failed for a batch: %s", exc)
            bars = PriceBatch().bars
        dead_batches = dead_batches + 1 if bars.empty else 0
        # A stock can lack one of these days and have the official figures of another.
        last = [before.get((r["symbol"], r["session_date"])) for r in store.records(bars)]
        moves = zip(bars["close"], last, strict=True)
        keep = [prev is not None and abs(c / prev - 1) <= GAP_MAX_MOVE for c, prev in moves]
        bars = bars[pd.Series(keep, index=bars.index, dtype=bool)]
        ids = {t.ticker: t.security_id for t in chunk if t.ticker in set(bars["symbol"])}
        with conn.transaction():
            store.upsert_bars(conn, ids, bars)
            store.record_success(conn, ids.values(), full=False)
        for d in bars["session_date"]:
            rebuilt[str(d)] = rebuilt.get(str(d), 0) + 1
    return rebuilt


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
    dead_batches = 0

    def fetch(chunk: list[Target], start: date | None) -> tuple[PriceBatch, list[Target]]:
        """The batch and the stocks it answered; the others are recorded as failed."""
        nonlocal first_batch, dead_batches
        if not first_batch:
            sleep(random.uniform(*cfg.pause))
        first_batch = False
        batch = fetch_with_retry(
            provider, [t.ticker for t in chunk], start, today, cfg.waits, sleep
        )
        ok = [t for t in chunk if t.ticker not in batch.errors]
        dead_batches = 0 if ok else dead_batches + 1
        with conn.transaction():
            for t in chunk:
                if t.ticker in batch.errors:
                    store.record_failure(conn, t.security_id, batch.errors[t.ticker])
                    result.failed[t.ticker] = batch.errors[t.ticker]
        return batch, ok

    # Both write a whole batch at once: a round trip per stock would take longer than Yahoo.
    def do_incremental(chunk: list[Target]) -> None:
        known = [t.last_success for t in chunk if t.last_success]
        batch, ok = fetch(chunk, (min(known) if known else today) - timedelta(days=LOOKBACK_DAYS))
        found = batch.actions[batch.actions["action"] == "split"]
        split_dates: dict[str, set[date]] = {}
        for symbol, ex_date in zip(found["symbol"], found["ex_date"], strict=True):
            split_dates.setdefault(symbol, set()).add(ex_date)
        with conn.transaction():
            stored = store.known_splits(conn, [t.security_id for t in ok])
            ids: dict[str, int] = {}
            for t in ok:
                if split_dates.get(t.ticker, set()) - stored.get(t.security_id, set()):
                    # Every stored price is now on the old scale: re-download all of it.
                    store.flag_full_refetch(conn, t.security_id)
                    result.new_splits.append(t.ticker)
                    split_refetch.append(Target(t.security_id, t.ticker, True, t.last_success, 0))
                else:
                    ids[t.ticker] = t.security_id
            result.rows_written += store.upsert_bars(
                conn, ids, batch.bars[batch.bars["symbol"].isin(ids)]
            )
            store.upsert_actions(conn, ids, batch.actions[batch.actions["symbol"].isin(ids)])
            store.record_success(conn, ids.values(), full=False)
        result.incremental_ok += len(ids)

    def do_full(chunk: list[Target]) -> None:
        batch, ok = fetch(chunk, None)
        ids = {t.ticker: t.security_id for t in ok}
        with conn.transaction():
            store.clear_history(conn, ids.values())
            bars = batch.bars[batch.bars["symbol"].isin(ids)]
            result.rows_written += store.load_full_history(conn, ids, bars, cutoff)
            store.upsert_actions(conn, ids, batch.actions[batch.actions["symbol"].isin(ids)])
            store.record_success(conn, ids.values(), full=True)
        result.full_ok += [t.ticker for t in ok]
        log.info("full history: %d stocks done", len(result.full_ok))

    def each(items: list[Target], step: Callable[[list[Target]], None]) -> None:
        for chunk in _chunks(items, cfg.batch_size):
            if dead_batches >= MAX_DEAD_BATCHES:
                result.not_tried += len(chunk)
            else:
                step(chunk)

    split_refetch: list[Target] = []
    # 1. Last night's failures first, 2. everyone else's recent days, 3. full histories
    #    (new stocks, flagged stocks, and splits found in step 1 or 2).
    each([t for t in incremental if t.failures], do_incremental)
    each([t for t in full if t.failures], do_full)
    each([t for t in incremental if not t.failures], do_incremental)
    each([t for t in full if not t.failures] + split_refetch, do_full)
    if result.not_tried:
        log.warning("the price provider stopped answering: %d stocks not tried", result.not_tried)
    elif cfg.mode == "nightly":
        answered = [t for t in targets if t.ticker not in result.failed]
        result.rebuilt = fill_gaps(conn, provider, answered, cfg, now, sleep)
    return result
