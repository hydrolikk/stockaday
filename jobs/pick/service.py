"""Writes the stock-of-the-day rows (SPEC §4.2).

The nightly run, on UTC date `today`:
  1. If today's row is missing (the run was late), it writes today's row with the fallback
     hash: the stock the website has been showing all day.
  2. If tomorrow's row is missing, it writes a random pick for tomorrow.
`pick-guard` (just after midnight) only does step 1.
Rows that exist, including manual ones, are never changed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import numpy as np
import psycopg

from jobs.pick.hashing import fallback_index, pick_seed


class NoEligibleStocks(RuntimeError):
    pass


@dataclass(frozen=True)
class Pick:
    pick_date: date
    security_id: int
    ticker: str
    method: str
    written: bool  # False when the row already existed


@dataclass
class PickResult:
    today: Pick
    tomorrow: Pick | None
    eligible_tomorrow: int | None

    def stats(self) -> dict[str, Any]:
        out: dict[str, Any] = {"today": _describe(self.today)}
        if self.tomorrow:
            out["tomorrow"] = _describe(self.tomorrow)
            out["eligible_tomorrow"] = self.eligible_tomorrow
        return out


def _describe(p: Pick) -> dict[str, Any]:
    return {"date": str(p.pick_date), "ticker": p.ticker, "method": p.method, "written": p.written}


def eligible(conn: psycopg.Connection[Any], d: date) -> list[int]:
    """Eligible security_ids on pick date d, sorted (the SQL function pick_eligible)."""
    return [r[0] for r in conn.execute("SELECT security_id FROM pick_eligible(%s)", (d,))]


def random_choice(d: date, ids: list[int]) -> int:
    if not ids:
        raise NoEligibleStocks(f"no eligible stocks on {d}")
    rng = np.random.default_rng(pick_seed(d))
    return int(rng.choice(np.array(ids, dtype=np.int64)))


def fallback_choice(d: date, ids: list[int]) -> int:
    if not ids:
        raise NoEligibleStocks(f"no eligible stocks on {d}")
    return ids[fallback_index(d, len(ids))]


def existing(conn: psycopg.Connection[Any], d: date) -> Pick | None:
    row = conn.execute(
        "SELECT p.security_id, s.ticker, p.method FROM stock_of_the_day p"
        " JOIN securities s USING (security_id) WHERE p.pick_date = %s",
        (d,),
    ).fetchone()
    return Pick(d, row[0], row[1], row[2], written=False) if row else None


def _write(conn: psycopg.Connection[Any], d: date, security_id: int, method: str) -> Pick:
    with conn.transaction():
        inserted = conn.execute(
            "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES (%s, %s, %s)"
            " ON CONFLICT (pick_date) DO NOTHING RETURNING pick_date",
            (d, security_id, method),
        ).fetchone()
    pick = existing(conn, d)
    assert pick is not None
    return Pick(d, pick.security_id, pick.ticker, pick.method, written=inserted is not None)


def ensure_today(conn: psycopg.Connection[Any], today: date) -> Pick:
    """Today's row, writing the fallback-hash pick if it is missing."""
    found = existing(conn, today)
    if found:
        return found
    return _write(conn, today, fallback_choice(today, eligible(conn, today)), "fallback_hash")


def run(conn: psycopg.Connection[Any], today: date, guard_only: bool = False) -> PickResult:
    today_pick = ensure_today(conn, today)
    if guard_only:
        return PickResult(today_pick, None, None)
    tomorrow = today + timedelta(days=1)
    found = existing(conn, tomorrow)
    if found:
        return PickResult(today_pick, found, None)
    ids = eligible(conn, tomorrow)
    return PickResult(
        today_pick, _write(conn, tomorrow, random_choice(tomorrow, ids), "random"), len(ids)
    )
