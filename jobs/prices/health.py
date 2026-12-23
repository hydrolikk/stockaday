"""Post-update health checks (SPEC §4.3). A failed check fails the job, which emails you."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

import psycopg

from jobs.prices.service import BENCHMARK
from jobs.sessions import finished_trading_days

COVERAGE_FAIL = 0.95
COVERAGE_WARN = 0.99
SANITY_FAIL_STOCKS = 20  # or 1% of the stocks, whichever is more
SANITY_FAIL_SHARE = 0.01
# The storage budget (SPEC §3.6). Neon's Launch plan bills storage instead of capping it, so
# this is the size we choose to stay under, not a hard limit: the warning fires at 80%.
DB_STORAGE_LIMIT_MB = 6000
DB_SIZE_WARN_BYTES = int(DB_STORAGE_LIMIT_MB * 0.8) * 1024 * 1024
NEW_LISTING_GRACE_DAYS = 3


@dataclass
class Health:
    latest_session: date | None
    expected: int = 0
    covered: int = 0
    missing: list[str] = field(default_factory=list)
    sanity: list[str] = field(default_factory=list)
    db_bytes: int = 0
    table_bytes: dict[str, int] = field(default_factory=dict)
    failures: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def coverage(self) -> float:
        return self.covered / self.expected if self.expected else 1.0

    @property
    def ok(self) -> bool:
        return not self.failures

    def stats(self) -> dict[str, Any]:
        return {
            "latest_session": str(self.latest_session),
            "coverage": round(self.coverage, 4),
            "covered": self.covered,
            "expected": self.expected,
            "missing": self.missing[:50],
            "sanity": self.sanity[:50],
            "db_mb": round(self.db_bytes / 2**20, 1),
            "failures": self.failures,
            "warnings": self.warnings,
        }


def check(conn: psycopg.Connection[Any], now: datetime | None = None) -> Health:
    """With `now`, also tells when the S&P 500 itself lacks the last finished session."""
    row = conn.execute(
        "SELECT max(session_date) FROM benchmark_prices WHERE symbol = %s", (BENCHMARK,)
    ).fetchone()
    h = Health(latest_session=row[0] if row else None)
    if h.latest_session is None:
        h.failures.append("no benchmark data: cannot tell the last market session")
        return h
    if now is not None and h.latest_session < (due := finished_trading_days(now, 1)[0]):
        h.warnings.append(
            f"no S&P 500 level for {due}: prices may be a session old (or the market was closed)"
        )

    rows = conn.execute(
        "SELECT s.ticker, EXISTS (SELECT 1 FROM daily_prices d WHERE d.security_id = s.security_id"
        "                          AND d.session_date = %(d)s)"
        " FROM securities s WHERE s.is_active AND (s.first_listed_seen <= %(d)s - %(grace)s"
        "  OR EXISTS (SELECT 1 FROM daily_prices p WHERE p.security_id = s.security_id))"
        " ORDER BY s.ticker",
        {"d": h.latest_session, "grace": NEW_LISTING_GRACE_DAYS},
    ).fetchall()
    h.expected = len(rows)
    h.covered = sum(1 for _, ok in rows if ok)
    h.missing = [t for t, ok in rows if not ok]
    if h.coverage < COVERAGE_FAIL:
        h.failures.append(f"price coverage {h.coverage:.1%} < {COVERAGE_FAIL:.0%}")
    elif h.coverage < COVERAGE_WARN:
        h.warnings.append(f"price coverage {h.coverage:.1%} < {COVERAGE_WARN:.0%}")

    # OHLC consistency (small tolerance for float32 rounding) and unexplained huge moves.
    bad = conn.execute(
        """
        WITH today AS (
          SELECT d.*, lag(close) OVER (PARTITION BY security_id ORDER BY session_date) AS prev
          FROM daily_prices d
          WHERE session_date >= %(d)s::date - 10 AND session_date <= %(d)s
        )
        SELECT s.ticker,
               CASE WHEN t.high < greatest(t.open, t.close) * 0.999
                      OR t.low > least(t.open, t.close) * 1.001 THEN 'ohlc'
                    ELSE 'move>80%%' END
        FROM today t JOIN securities s USING (security_id)
        WHERE t.session_date = %(d)s AND (
              t.high < greatest(t.open, t.close) * 0.999
           OR t.low > least(t.open, t.close) * 1.001
           OR (t.prev IS NOT NULL AND abs(t.close / t.prev - 1) > 0.8
               AND NOT EXISTS (SELECT 1 FROM corporate_actions c
                               WHERE c.security_id = t.security_id AND c.action = 'split'
                                 AND c.ex_date = t.session_date)))
        ORDER BY s.ticker
        """,
        {"d": h.latest_session},
    ).fetchall()
    h.sanity = [f"{t} ({why})" for t, why in bad]
    limit = max(SANITY_FAIL_STOCKS, int(h.expected * SANITY_FAIL_SHARE))
    if len(bad) > limit:
        h.failures.append(f"{len(bad)} stocks fail sanity checks (limit {limit})")
    elif bad:
        h.warnings.append(f"{len(bad)} stocks fail sanity checks")

    size = conn.execute("SELECT pg_database_size(current_database())").fetchone()
    h.db_bytes = int(size[0]) if size else 0
    h.table_bytes = {
        name: int(b)
        for name, b in conn.execute(
            "SELECT relname, pg_total_relation_size(relid) FROM pg_stat_user_tables ORDER BY 2 DESC"
        )
    }
    if h.db_bytes > DB_SIZE_WARN_BYTES:
        h.warnings.append(
            f"database is {h.db_bytes / 2**20:.0f} MB"
            f" (warn at 80% of the {DB_STORAGE_LIMIT_MB} MB budget)"
        )
    return h
