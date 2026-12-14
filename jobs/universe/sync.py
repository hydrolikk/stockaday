"""Apply today's directory to the database: change log, new listings, delistings, renames."""

from __future__ import annotations

import csv
import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

import psycopg

from jobs.universe.classify import Classification, SecFacts, classify
from jobs.universe.directory import DirectoryRow
from jobs.universe.sec_tickers import lookup_cik


class TooManyRemovals(RuntimeError):
    """Refuse to mark a large share of the universe delisted from one file (likely bad data)."""


MAX_REMOVED_FRACTION = 0.05
MAX_REMOVED_FLOOR = 10


@dataclass
class SyncResult:
    initial_load: bool
    nyse_rows: int = 0
    kept: int = 0
    excluded_by_kind: Counter[str] = field(default_factory=Counter)
    directory_added: list[str] = field(default_factory=list)
    directory_removed: list[str] = field(default_factory=list)
    listed: list[str] = field(default_factory=list)
    delisted: list[str] = field(default_factory=list)
    relisted: list[str] = field(default_factory=list)
    renamed: list[tuple[str, str]] = field(default_factory=list)
    cik_mapped: int = 0
    unmapped: list[str] = field(default_factory=list)

    def stats(self) -> dict[str, Any]:
        return {
            "initial_load": self.initial_load,
            "nyse_rows": self.nyse_rows,
            "kept": self.kept,
            "excluded_by_kind": dict(self.excluded_by_kind),
            "directory_added": len(self.directory_added),
            "directory_removed": len(self.directory_removed),
            "listed": self.listed[:50],
            "delisted": self.delisted[:50],
            "relisted": self.relisted,
            "renamed": self.renamed,
            "cik_mapped": self.cik_mapped,
            "unmapped_count": len(self.unmapped),
        }


def load_overrides(conn: psycopg.Connection[Any]) -> dict[str, tuple[str, str]]:
    rows = conn.execute("SELECT act_symbol, action, reason FROM universe_overrides").fetchall()
    return {r[0]: (r[1], r[2]) for r in rows}


def load_sec_facts(
    conn: psycopg.Connection[Any], symbols: list[str], cik_map: dict[str, int] | None
) -> dict[str, SecFacts]:
    """act_symbol -> what the sec job learned about its company, for symbols whose CIK it has
    fetched. The CIK comes from today's SEC ticker map, or from `securities` if it was skipped."""
    by_cik = {
        cik: SecFacts(sic, ncsr)
        for cik, sic, ncsr in conn.execute(
            "SELECT cik, sic_code, files_ncsr FROM sec_companies WHERE submissions_at IS NOT NULL"
        )
    }
    if not by_cik:
        return {}
    if cik_map is not None:
        ciks = {sym: lookup_cik(sym, cik_map) for sym in symbols}
    else:
        # Inactive rows too: a stock excluded by these rules must stay excluded.
        ciks = {
            t: c
            for t, c in conn.execute(
                "SELECT DISTINCT ON (ticker) ticker, cik FROM securities WHERE cik IS NOT NULL"
                " ORDER BY ticker, is_active DESC, delisted_on DESC"
            )
        }
    return {sym: by_cik[c] for sym in symbols if (c := ciks.get(sym)) is not None and c in by_cik}


def _log(
    conn: psycopg.Connection[Any], day: date, symbol: str, kind: str, detail: dict[str, Any]
) -> None:
    conn.execute(
        "INSERT INTO directory_changes (change_date, act_symbol, change_type, detail)"
        " VALUES (%s, %s, %s, %s)",
        (day, symbol, kind, json.dumps(detail)),
    )


def sync(
    conn: psycopg.Connection[Any],
    nyse_rows: list[DirectoryRow],
    today: date,
    cik_map: dict[str, int] | None,
    *,
    force: bool = False,
) -> tuple[SyncResult, dict[str, Classification]]:
    """Runs in one transaction: either the whole day applies, or nothing does."""
    with conn.transaction():
        overrides = load_overrides(conn)
        sec = load_sec_facts(conn, [r.act_symbol for r in nyse_rows], cik_map)
        classes = {r.act_symbol: classify(r, overrides, sec.get(r.act_symbol)) for r in nyse_rows}
        rows = {r.act_symbol: r for r in nyse_rows}

        prev = {
            sym: (name, kind)
            for sym, name, kind in conn.execute(
                "SELECT act_symbol, security_name, classification FROM directory_current"
            )
        }
        result = SyncResult(initial_load=not prev, nyse_rows=len(rows))

        # 1. Directory-level change log (every NYSE row, included or not).
        if prev:
            for sym in sorted(rows.keys() - prev.keys()):
                result.directory_added.append(sym)
                _log(
                    conn,
                    today,
                    sym,
                    "added",
                    {"name": rows[sym].security_name, "classification": classes[sym].kind},
                )
            for sym in sorted(prev.keys() - rows.keys()):
                result.directory_removed.append(sym)
                _log(
                    conn,
                    today,
                    sym,
                    "removed",
                    {"name": prev[sym][0], "classification": prev[sym][1]},
                )
            for sym in sorted(rows.keys() & prev.keys()):
                old_name, old_kind = prev[sym]
                if old_name != rows[sym].security_name:
                    _log(
                        conn,
                        today,
                        sym,
                        "name_changed",
                        {"from": old_name, "to": rows[sym].security_name},
                    )
                if old_kind != classes[sym].kind:
                    _log(
                        conn,
                        today,
                        sym,
                        "reclassified",
                        {"from": old_kind, "to": classes[sym].kind},
                    )

        # 2. Universe membership.
        included = {s for s, c in classes.items() if c.included}
        result.kept = len(included)
        result.excluded_by_kind = Counter(c.kind for c in classes.values() if not c.included)

        def cik_for(sym: str) -> int | None:
            return lookup_cik(sym, cik_map) if cik_map is not None else None

        active = {
            ticker: (sid, cik)
            for sid, ticker, cik in conn.execute(
                "SELECT security_id, ticker, cik FROM securities WHERE is_active"
            )
        }
        gone = sorted(active.keys() - included)
        new = sorted(included - active.keys())

        limit = max(MAX_REMOVED_FLOOR, int(MAX_REMOVED_FRACTION * len(active)))
        if active and len(gone) > limit and not force:
            raise TooManyRemovals(
                f"{len(gone)} of {len(active)} active stocks would be delisted (limit {limit}). "
                "Check the source file; re-run with --force if this is real."
            )

        # Renames: one gone and one new ticker sharing a CIK, and no other candidates.
        gone_by_cik: dict[int, list[str]] = {}
        for t in gone:
            cik = active[t][1]
            if cik is not None:
                gone_by_cik.setdefault(cik, []).append(t)
        new_by_cik: dict[int, list[str]] = {}
        for t in new:
            cik = cik_for(t)
            if cik is not None:
                new_by_cik.setdefault(cik, []).append(t)
        for cik, olds in gone_by_cik.items():
            news = new_by_cik.get(cik, [])
            if len(olds) == 1 and len(news) == 1:
                old, nw = olds[0], news[0]
                sid = active[old][0]
                conn.execute(
                    "UPDATE securities SET ticker = %s, name = %s, updated_at = now()"
                    " WHERE security_id = %s",
                    (nw, rows[nw].security_name, sid),
                )
                conn.execute(
                    "UPDATE ticker_history SET valid_to = %s"
                    " WHERE security_id = %s AND valid_to IS NULL",
                    (today, sid),
                )
                conn.execute(
                    "INSERT INTO ticker_history (security_id, ticker, valid_from)"
                    " VALUES (%s, %s, %s)",
                    (sid, nw, today),
                )
                _log(conn, today, nw, "renamed", {"from": old, "to": nw, "cik": cik})
                result.renamed.append((old, nw))
                gone.remove(old)
                new.remove(nw)

        for t in gone:
            sid = active[t][0]
            conn.execute(
                "UPDATE securities SET is_active = false, delisted_on = %s, updated_at = now()"
                " WHERE security_id = %s",
                (today, sid),
            )
            conn.execute(
                "UPDATE ticker_history SET valid_to = %s"
                " WHERE security_id = %s AND valid_to IS NULL",
                (today, sid),
            )
            result.delisted.append(t)

        for t in new:
            cik = cik_for(t)
            # Same ticker and same company coming back (e.g. a reclassification undone).
            back = (
                conn.execute(
                    "SELECT security_id FROM securities WHERE ticker = %s AND NOT is_active"
                    " AND cik IS NOT DISTINCT FROM %s ORDER BY delisted_on DESC LIMIT 1",
                    (t, cik),
                ).fetchone()
                if cik is not None
                else None
            )
            if back:
                conn.execute(
                    "UPDATE securities SET is_active = true, delisted_on = NULL, name = %s,"
                    " updated_at = now() WHERE security_id = %s",
                    (rows[t].security_name, back[0]),
                )
                conn.execute(
                    "INSERT INTO ticker_history (security_id, ticker, valid_from)"
                    " VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
                    (back[0], t, today),
                )
                result.relisted.append(t)
                continue
            row = conn.execute(
                "INSERT INTO securities (ticker, name, cik, first_listed_seen)"
                " VALUES (%s, %s, %s, %s) RETURNING security_id",
                (t, rows[t].security_name, cik, today),
            ).fetchone()
            assert row is not None
            conn.execute(
                "INSERT INTO ticker_history (security_id, ticker, valid_from) VALUES (%s, %s, %s)",
                (row[0], t, today),
            )
            result.listed.append(t)

        # 3. Refresh names and CIKs of everything still active.
        for t in included:
            if cik_map is None:
                conn.execute(
                    "UPDATE securities SET name = %s WHERE ticker = %s AND is_active"
                    " AND name <> %s",
                    (rows[t].security_name, t, rows[t].security_name),
                )
            else:
                conn.execute(
                    "UPDATE securities SET name = %s, cik = %s, updated_at = now()"
                    " WHERE ticker = %s AND is_active"
                    " AND (name <> %s OR cik IS DISTINCT FROM %s)",
                    (rows[t].security_name, cik_for(t), t, rows[t].security_name, cik_for(t)),
                )
        conn.execute(
            "UPDATE securities s SET is_multi_class = (s.cik IS NOT NULL AND s.is_active AND"
            " (SELECT count(*) FROM securities o WHERE o.is_active AND o.cik = s.cik) > 1)"
        )

        mapped = conn.execute(
            "SELECT ticker, cik FROM securities WHERE is_active ORDER BY ticker"
        ).fetchall()
        result.cik_mapped = sum(1 for _, c in mapped if c is not None)
        result.unmapped = [t for t, c in mapped if c is None]

        # 4. Replace the directory snapshot.
        conn.execute("DELETE FROM directory_current")
        with conn.cursor().copy(
            "COPY directory_current (act_symbol, security_name, cqs_symbol, etf, test_issue,"
            " classification, exclusion_reason, seen_on) FROM STDIN"
        ) as copy:
            for sym, r in rows.items():
                c = classes[sym]
                copy.write_row(
                    (
                        sym,
                        r.security_name,
                        r.cqs_symbol,
                        r.etf,
                        r.test_issue,
                        c.kind,
                        c.reason,
                        today,
                    )
                )
    return result, classes


def write_report(
    path: Path,
    nyse_rows: list[DirectoryRow],
    classes: dict[str, Classification],
    cik_map: dict[str, int] | None,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["act_symbol", "security_name", "included", "classification", "reason", "cik"])
        for r in sorted(
            nyse_rows,
            key=lambda r: (
                not classes[r.act_symbol].included,
                classes[r.act_symbol].kind,
                r.act_symbol,
            ),
        ):
            c = classes[r.act_symbol]
            cik = lookup_cik(r.act_symbol, cik_map) if cik_map is not None else None
            w.writerow(
                [r.act_symbol, r.security_name, c.included, c.kind, c.reason or "", cik or ""]
            )
