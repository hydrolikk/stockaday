"""Database writes for prices. Bulk loads go through COPY into a temp table, then upsert."""

from __future__ import annotations

import math
from collections.abc import Collection
from datetime import date
from typing import Any

import pandas as pd
import psycopg

DAILY_RETENTION_YEARS = 5


def records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Rows as plain dicts (keeps pandas' typing out of the loops below)."""
    return df.to_dict("records")  # type: ignore[return-value]


DAILY_RETENTION_EXTRA_DAYS = 30


def upsert_bars(conn: psycopg.Connection[Any], ids: dict[str, int], bars: pd.DataFrame) -> int:
    """Insert or update daily bars. Rows with a non-finite or non-positive price are skipped."""
    if bars.empty:
        return 0
    conn.execute(
        "CREATE TEMP TABLE IF NOT EXISTS _bars (LIKE daily_prices INCLUDING DEFAULTS)"
        " ON COMMIT DELETE ROWS"
    )
    n = 0
    with conn.cursor().copy(
        "COPY _bars (security_id, session_date, open, high, low, close, volume) FROM STDIN"
    ) as copy:
        for r in records(bars):
            vals = (float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]))
            if not all(math.isfinite(v) and v > 0 for v in vals):
                continue
            vol = int(r["volume"]) if pd.notna(r["volume"]) else 0
            copy.write_row((ids[r["symbol"]], r["session_date"], *vals, max(vol, 0)))
            n += 1
    conn.execute(
        "INSERT INTO daily_prices SELECT DISTINCT ON (security_id, session_date) * FROM _bars"
        " ORDER BY security_id, session_date"
        " ON CONFLICT (security_id, session_date) DO UPDATE SET open = EXCLUDED.open,"
        " high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close,"
        " volume = EXCLUDED.volume"
    )
    conn.execute("DELETE FROM _bars")
    return n


def load_full_history(
    conn: psycopg.Connection[Any], ids: dict[str, int], bars: pd.DataFrame, cutoff: date
) -> int:
    """Load the full history of a batch of stocks (after clear_history): weeks before `cutoff`'s
    week go straight to weekly_prices, the rest to daily_prices. Writing old days to daily and
    moving them later would leave millions of dead rows behind. Returns daily rows written."""
    week_start = conn.execute("SELECT date_trunc('week', %s::date)::date", (cutoff,)).fetchone()
    assert week_start is not None
    conn.execute(
        "CREATE TEMP TABLE IF NOT EXISTS _full (LIKE daily_prices INCLUDING DEFAULTS)"
        " ON COMMIT DELETE ROWS"
    )
    conn.execute("DELETE FROM _full")
    with conn.cursor().copy(
        "COPY _full (security_id, session_date, open, high, low, close, volume) FROM STDIN"
    ) as copy:
        for r in records(bars):
            vals = (float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]))
            if not all(math.isfinite(v) and v > 0 for v in vals):
                continue
            vol = int(r["volume"]) if pd.notna(r["volume"]) else 0
            copy.write_row((ids[r["symbol"]], r["session_date"], *vals, max(vol, 0)))
    conn.execute(
        """
        INSERT INTO weekly_prices (security_id, week_end, open, high, low, close, volume)
        SELECT security_id, max(session_date),
               (array_agg(open ORDER BY session_date))[1], max(high), min(low),
               (array_agg(close ORDER BY session_date DESC))[1], sum(volume)
        FROM (SELECT DISTINCT ON (security_id, session_date) * FROM _full
              ORDER BY security_id, session_date) f
        WHERE session_date < %s
        GROUP BY security_id, date_trunc('week', session_date)
        """,
        (week_start[0],),
    )
    cur = conn.execute(
        "INSERT INTO daily_prices SELECT DISTINCT ON (security_id, session_date) * FROM _full"
        " WHERE session_date >= %s ORDER BY security_id, session_date",
        (week_start[0],),
    )
    conn.execute("DELETE FROM _full")
    return cur.rowcount


def upsert_actions(
    conn: psycopg.Connection[Any], ids: dict[str, int], actions: pd.DataFrame
) -> None:
    if actions.empty:
        return
    with conn.cursor() as cur:  # one batch: a full history can hold hundreds of dividends
        cur.executemany(
            "INSERT INTO corporate_actions (security_id, ex_date, action, value)"
            " VALUES (%s, %s, %s, %s) ON CONFLICT (security_id, ex_date, action)"
            " DO UPDATE SET value = EXCLUDED.value",
            [
                (ids[r["symbol"]], r["ex_date"], r["action"], float(r["value"]))
                for r in records(actions)
            ],
        )


def known_splits(
    conn: psycopg.Connection[Any], security_ids: Collection[int]
) -> dict[int, set[date]]:
    """The stored split dates of these stocks; a stock without any has no entry."""
    out: dict[int, set[date]] = {}
    for sid, ex_date in conn.execute(
        "SELECT security_id, ex_date FROM corporate_actions"
        " WHERE security_id = ANY(%s) AND action = 'split'",
        (list(security_ids),),
    ):
        out.setdefault(sid, set()).add(ex_date)
    return out


def clear_history(conn: psycopg.Connection[Any], security_ids: Collection[int]) -> None:
    """Before a full re-download: every stored price may be on the wrong split scale."""
    for table in ("daily_prices", "weekly_prices", "corporate_actions"):
        conn.execute(f"DELETE FROM {table} WHERE security_id = ANY(%s)", (list(security_ids),))


def upsert_benchmark(conn: psycopg.Connection[Any], symbol: str, bars: pd.DataFrame) -> int:
    n = 0
    for r in records(bars):
        if pd.notna(r["close"]) and float(r["close"]) > 0:
            conn.execute(
                "INSERT INTO benchmark_prices (symbol, session_date, close) VALUES (%s, %s, %s)"
                " ON CONFLICT (symbol, session_date) DO UPDATE SET close = EXCLUDED.close",
                (symbol, r["session_date"], float(r["close"])),
            )
            n += 1
    return n


def missing_sessions(
    conn: psycopg.Connection[Any], security_ids: Collection[int], days: Collection[date]
) -> list[tuple[int, date, float]]:
    """(stock, day, its last close before) where a stock that was trading has no bar that day."""
    return conn.execute(
        "SELECT s.id, d.day, before.close FROM unnest(%(ids)s::int[]) s(id)"
        " CROSS JOIN unnest(%(days)s::date[]) d(day)"
        " CROSS JOIN LATERAL (SELECT close FROM daily_prices p WHERE p.security_id = s.id"
        "   AND p.session_date < d.day AND p.session_date >= d.day - 10"
        "   ORDER BY session_date DESC LIMIT 1) before"
        " WHERE NOT EXISTS (SELECT 1 FROM daily_prices p"
        "   WHERE p.security_id = s.id AND p.session_date = d.day)"
        " ORDER BY s.id, d.day",
        {"ids": list(security_ids), "days": list(days)},
    ).fetchall()


def record_success(
    conn: psycopg.Connection[Any], security_ids: Collection[int], full: bool
) -> None:
    if not security_ids:
        return
    conn.execute(
        "INSERT INTO price_fetch_status AS s (security_id, last_success_session, last_attempt_at,"
        "  last_full_fetch_at, consecutive_failures, last_error, needs_full_refetch)"
        " SELECT i, (SELECT max(session_date) FROM daily_prices WHERE security_id = i),"
        "  now(), CASE WHEN %(full)s THEN now() END, 0, NULL, false"
        " FROM unnest(%(ids)s::int[]) i"
        " ON CONFLICT (security_id) DO UPDATE SET"
        "  last_success_session = EXCLUDED.last_success_session, last_attempt_at = now(),"
        "  last_full_fetch_at = COALESCE(EXCLUDED.last_full_fetch_at, s.last_full_fetch_at),"
        "  consecutive_failures = 0, last_error = NULL,"
        "  needs_full_refetch = s.needs_full_refetch AND NOT %(full)s",
        {"ids": list(security_ids), "full": full},
    )


def record_failure(conn: psycopg.Connection[Any], security_id: int, error: str) -> None:
    conn.execute(
        "INSERT INTO price_fetch_status AS s (security_id, last_attempt_at, consecutive_failures,"
        "  last_error) VALUES (%s, now(), 1, %s)"
        " ON CONFLICT (security_id) DO UPDATE SET last_attempt_at = now(),"
        "  consecutive_failures = s.consecutive_failures + 1, last_error = EXCLUDED.last_error",
        (security_id, error[:500]),
    )


def flag_full_refetch(conn: psycopg.Connection[Any], security_id: int) -> None:
    conn.execute(
        "INSERT INTO price_fetch_status (security_id, needs_full_refetch) VALUES (%s, true)"
        " ON CONFLICT (security_id) DO UPDATE SET needs_full_refetch = true",
        (security_id,),
    )


def compact(
    conn: psycopg.Connection[Any], cutoff: date, security_ids: list[int] | None = None
) -> int:
    """Move daily rows of whole ISO weeks before `cutoff` into weekly_prices. Returns rows moved."""
    week_start = conn.execute("SELECT date_trunc('week', %s::date)::date", (cutoff,)).fetchone()
    assert week_start is not None
    where = "session_date < %(ws)s"
    params: dict[str, Any] = {"ws": week_start[0]}
    if security_ids is not None:
        where += " AND security_id = ANY(%(ids)s)"
        params["ids"] = security_ids
    conn.execute(
        f"""
        INSERT INTO weekly_prices (security_id, week_end, open, high, low, close, volume)
        SELECT security_id, max(session_date),
               (array_agg(open ORDER BY session_date))[1],
               max(high), min(low),
               (array_agg(close ORDER BY session_date DESC))[1],
               sum(volume)
        FROM daily_prices WHERE {where}
        GROUP BY security_id, date_trunc('week', session_date)
        ON CONFLICT (security_id, week_end) DO UPDATE SET open = EXCLUDED.open,
          high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close,
          volume = EXCLUDED.volume
        """,
        params,
    )
    cur = conn.execute(f"DELETE FROM daily_prices WHERE {where}", params)
    return cur.rowcount


def daily_cutoff(latest_session: date) -> date:
    """Oldest session kept as daily data: 5 years + 30 days before the latest session."""
    try:
        five = latest_session.replace(year=latest_session.year - DAILY_RETENTION_YEARS)
    except ValueError:  # 29 February
        five = latest_session.replace(year=latest_session.year - DAILY_RETENTION_YEARS, day=28)
    return five - pd.Timedelta(days=DAILY_RETENTION_EXTRA_DAYS).to_pytimedelta()
