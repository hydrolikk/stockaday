"""The insider-trades job (SPEC §6.8): read the Form 4s that jobs.sec listed, newest first, and
keep their open-market purchases and sales.

Each filing is downloaded once through the shared SEC client. A run stops after `max_minutes`
or `limit` filings, so the first backfill (about a year of Form 4s for every company) spreads
over a few nights while the newest filings always come first. Filings older than the
retention window are deleted with their trades.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

import psycopg

from jobs.insiders.parse import parse_form4
from jobs.sec.parse import ARCHIVES

log = logging.getLogger(__name__)

KEEP_DAYS = 400  # a year of trades on the site, plus margin


class TextSource(Protocol):
    def get_text(self, url: str) -> str: ...


@dataclass
class InsidersResult:
    pending: int = 0
    read: int = 0
    trades: int = 0
    other_issuer: int = 0
    failed: dict[str, str] = field(default_factory=dict)
    deleted: int = 0
    left: int = 0

    def stats(self) -> dict[str, Any]:
        return {
            "pending": self.pending,
            "read": self.read,
            "trades": self.trades,
            "other_issuer": self.other_issuer,
            "failed": len(self.failed),
            "deleted": self.deleted,
            "left": self.left,
        }


def form4_url(cik: int, accession_no: str, document: str) -> str:
    return f"{ARCHIVES}/{cik}/{accession_no.replace('-', '')}/{document}"


def _is_not_found(exc: BaseException) -> bool:
    response = getattr(exc, "response", None)
    return getattr(response, "status_code", None) == 404


def run(
    conn: psycopg.Connection[Any],
    source: TextSource,
    now: datetime | None = None,
    limit: int | None = None,
    max_minutes: float | None = None,
) -> InsidersResult:
    now = now or datetime.now(UTC)
    result = InsidersResult()
    with conn.transaction():
        cur = conn.execute(
            "DELETE FROM insider_filings WHERE accepted_at < %s",
            (now - timedelta(days=KEEP_DAYS),),
        )
        result.deleted = max(cur.rowcount, 0)
    pending = conn.execute(
        "SELECT accession_no, cik, document FROM insider_filings WHERE fetched_at IS NULL"
        " ORDER BY accepted_at DESC, accession_no LIMIT %s",
        (limit or 1_000_000,),
    ).fetchall()
    result.pending = len(pending)
    deadline = time.monotonic() + max_minutes * 60 if max_minutes else None
    for accession_no, cik, document in pending:
        if deadline is not None and time.monotonic() > deadline:
            break
        try:
            form = parse_form4(source.get_text(form4_url(cik, accession_no, document)))
        except Exception as exc:
            if not _is_not_found(exc) and not isinstance(exc, SyntaxError):
                msg = f"{type(exc).__name__}: {exc}"
                log.warning("Form 4 %s failed: %s", accession_no, msg)
                result.failed[accession_no] = msg
                conn.execute(
                    "UPDATE insider_filings SET error = %s WHERE accession_no = %s",
                    (msg[:500], accession_no),
                )
                conn.commit()
                continue
            # Gone or not XML: nothing to read, ever.
            with conn.transaction():
                conn.execute(
                    "UPDATE insider_filings SET fetched_at = %s, error = %s"
                    " WHERE accession_no = %s",
                    (now, f"{type(exc).__name__}"[:500], accession_no),
                )
            result.read += 1
            continue
        mine = form.issuer_cik == cik
        with conn.transaction():
            if mine and form.trades:
                with conn.cursor() as c:
                    c.executemany(
                        "INSERT INTO insider_trades (accession_no, seq, cik, owner_name,"
                        " owner_role, trade_date, code, shares, price, shares_after, planned,"
                        " after_exercise) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
                        " ON CONFLICT (accession_no, seq) DO NOTHING",
                        [
                            (
                                accession_no,
                                t.seq,
                                cik,
                                t.owner_name[:200],
                                t.owner_role[:200],
                                t.trade_date,
                                t.code,
                                t.shares,
                                t.price,
                                t.shares_after,
                                t.planned,
                                t.after_exercise,
                            )  # fmt: skip
                            for t in form.trades
                        ],
                    )
                result.trades += len(form.trades)
            conn.execute(
                "UPDATE insider_filings SET fetched_at = %s, error = %s WHERE accession_no = %s",
                (now, None if mine else "other issuer", accession_no),
            )
        result.read += 1
        result.other_issuer += 0 if mine else 1
        if result.read % 500 == 0:
            log.info("insiders: %d/%d Form 4s", result.read, len(pending))
    row = conn.execute("SELECT count(*) FROM insider_filings WHERE fetched_at IS NULL").fetchone()
    result.left = int(row[0]) if row else 0
    return result
