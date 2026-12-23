"""The nightly SEC job (SPEC §4): filings for every active CIK, companyfacts when they changed.

Per CIK:
1. GET submissions (one request). On the first load, also the older history pages that reach
   back into the 10-year retention window.
2. Upsert company info (SIC, foreign-filer flag) and filings of the kept forms, each placed on
   its trading session (§6.1).
3. GET companyfacts only if never fetched, or a 10-K/10-Q/20-F/40-F (or amendment) arrived
   since the last fetch. The stored facts for the CIK are replaced as a whole.
A CIK that fails is recorded and comes first the next night; the others still update.
Finally, SIC code, sector and the foreign-filer flag are copied to `securities`.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any, Protocol

import httpx
import psycopg

from jobs.sec import forms
from jobs.sec.parse import (
    Company,
    Fact,
    Filing,
    InsiderRef,
    parse_companyfacts,
    parse_filing_rows,
    parse_submissions,
)
from jobs.sessions import SessionCalendar, load_calendar

log = logging.getLogger(__name__)

SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
OLDER_PAGE_URL = "https://data.sec.gov/submissions/{name}"
FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

FILINGS_YEARS = 10
INSIDER_DAYS = 365  # Form 4s listed for jobs.insiders (SPEC §6.8)
FACTS_YEARS = 6  # TTM EPS with restatements; 4 fiscal years and the balance sheet before them
SIC_BLANK_CHECK = 6770  # SPACs


class JsonSource(Protocol):
    def get_json(self, url: str) -> Any: ...


@dataclass
class SecConfig:
    tickers: Sequence[str] | None = None
    limit: int | None = None


@dataclass
class SecResult:
    requested: int = 0
    updated: int = 0
    new_filings: int = 0
    new_earnings: int = 0
    new_form4: int = 0
    facts_fetched: int = 0
    facts_rows: int = 0
    older_pages: int = 0
    failed: dict[int, str] = field(default_factory=dict)
    foreign_filers: int = 0
    spacs_by_sic: list[str] = field(default_factory=list)
    funds_by_ncsr: list[str] = field(default_factory=list)

    def stats(self) -> dict[str, Any]:
        return {
            "requested": self.requested,
            "updated": self.updated,
            "new_filings": self.new_filings,
            "new_earnings": self.new_earnings,
            "new_form4": self.new_form4,
            "facts_fetched": self.facts_fetched,
            "facts_rows": self.facts_rows,
            "older_pages": self.older_pages,
            "failed": {str(k): v for k, v in list(self.failed.items())[:50]},
            "failed_count": len(self.failed),
            "foreign_filers": self.foreign_filers,
            "spacs_by_sic": self.spacs_by_sic,
            "funds_by_ncsr": self.funds_by_ncsr,
        }


def years_before(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year - years)
    except ValueError:  # 29 Feb
        return d.replace(year=d.year - years, day=28)


def load_targets(conn: psycopg.Connection[Any], cfg: SecConfig) -> list[int]:
    """Active CIKs: failed last time first, then never fetched, then the rest."""
    rows = conn.execute(
        "SELECT s.cik FROM securities s LEFT JOIN sec_companies c USING (cik)"
        " WHERE s.is_active AND s.cik IS NOT NULL"
        " AND (%(t)s::text[] IS NULL OR s.ticker = ANY(%(t)s))"
        " GROUP BY s.cik, c.consecutive_failures, c.submissions_at"
        " ORDER BY coalesce(c.consecutive_failures, 0) > 0 DESC,"
        " c.submissions_at IS NOT NULL, s.cik",
        {"t": list(cfg.tickers) if cfg.tickers else None},
    ).fetchall()
    ciks = [r[0] for r in rows]
    return ciks[: cfg.limit] if cfg.limit is not None else ciks


def _is_not_found(exc: BaseException) -> bool:
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 404


def fetch_company(
    source: JsonSource, cik: int, cutoff: date, loaded_from: date | None
) -> tuple[Company, int]:
    """Submissions plus any older pages still needed. Returns (company, older pages read)."""
    company = parse_submissions(source.get_json(SUBMISSIONS_URL.format(cik=cik)))
    pages = 0
    if loaded_from is None or loaded_from > cutoff:
        for page in company.older_pages:
            if page.filing_to >= cutoff:
                payload = source.get_json(OLDER_PAGE_URL.format(name=page.name))
                company.filings.extend(parse_filing_rows(payload, cik))
                pages += 1
    company.filings = [f for f in company.filings if f.accepted_at.date() >= cutoff]
    return company, pages


def _upsert_company(conn: psycopg.Connection[Any], c: Company, cutoff: date, now: datetime) -> None:
    conn.execute(
        "INSERT INTO sec_companies (cik, name, entity_type, sic_code, sic_description,"
        " latest_annual_form, is_foreign_filer, files_ncsr, sec_tickers, filings_loaded_from,"
        " last_accepted_at, submissions_at, last_attempt_at, consecutive_failures, last_error)"
        " VALUES (%(cik)s, %(name)s, %(et)s, %(sic)s, %(sicd)s, %(ann)s, %(foreign)s, %(ncsr)s,"
        " %(tickers)s, %(from)s, %(last)s, %(now)s, %(now)s, 0, NULL)"
        " ON CONFLICT (cik) DO UPDATE SET name = EXCLUDED.name, entity_type = EXCLUDED.entity_type,"
        " sic_code = EXCLUDED.sic_code, sic_description = EXCLUDED.sic_description,"
        " latest_annual_form = EXCLUDED.latest_annual_form,"
        " is_foreign_filer = EXCLUDED.is_foreign_filer, files_ncsr = EXCLUDED.files_ncsr,"
        " sec_tickers = EXCLUDED.sec_tickers,"
        " filings_loaded_from ="
        "   LEAST(sec_companies.filings_loaded_from, EXCLUDED.filings_loaded_from),"
        " last_accepted_at = GREATEST(sec_companies.last_accepted_at, EXCLUDED.last_accepted_at),"
        " submissions_at = EXCLUDED.submissions_at, last_attempt_at = EXCLUDED.last_attempt_at,"
        " consecutive_failures = 0, last_error = NULL",
        {
            "cik": c.cik,
            "name": c.name,
            "et": c.entity_type,
            "sic": c.sic_code,
            "sicd": c.sic_description,
            "ann": c.latest_annual_form,
            "foreign": c.is_foreign_filer,
            "ncsr": c.files_ncsr,
            "tickers": c.tickers,
            "from": cutoff,
            "last": max((f.accepted_at for f in c.filings), default=None),
            "now": now,
        },
    )


def upsert_insider_refs(
    conn: psycopg.Connection[Any], refs: Sequence[InsiderRef], since: datetime
) -> int:
    """List the company's Form 4s of the last year for jobs.insiders; known ones are kept as
    they are. Returns how many were new."""
    rows = [r for r in refs if r.accepted_at >= since]
    if not rows:
        return 0
    known = {
        r[0]
        for r in conn.execute(
            "SELECT accession_no FROM insider_filings WHERE accession_no = ANY(%s)",
            ([r.accession_no for r in rows],),
        )
    }
    rows = [r for r in rows if r.accession_no not in known]
    if not rows:
        return 0
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO insider_filings (accession_no, cik, accepted_at, document)"
            " VALUES (%s, %s, %s, %s) ON CONFLICT (accession_no) DO NOTHING",
            [(r.accession_no, r.cik, r.accepted_at, r.document) for r in rows],
        )
        return max(cur.rowcount, 0)


def upsert_filings(
    conn: psycopg.Connection[Any], filings: list[Filing], cal: SessionCalendar
) -> list[str]:
    """Insert new filings and refresh changed ones (a company lists its last years of filings
    every night: rewriting them all would be most of the job). Returns the new ones'
    accession numbers."""
    if not filings:
        return []
    known = {
        r[0]: r
        for r in conn.execute(
            "SELECT accession_no, cik, form_type, is_amendment, accepted_at, report_date, items,"
            " is_earnings, title, url, session_date FROM filings WHERE accession_no = ANY(%s)",
            ([f.accession_no for f in filings],),
        )
    }
    rows = [
        (
            f.accession_no,
            f.cik,
            f.form_type,
            f.is_amendment,
            f.accepted_at,
            f.report_date,
            f.items,
            f.is_earnings,
            f.title,
            f.url,
            cal.place(f.accepted_at),
        )
        for f in filings
    ]
    changed = [r for r in rows if known.get(r[0]) != r]
    if not changed:
        return []
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
            " report_date, items, is_earnings, title, url, session_date)"
            " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
            " ON CONFLICT (accession_no) DO UPDATE SET form_type = EXCLUDED.form_type,"
            " is_amendment = EXCLUDED.is_amendment, accepted_at = EXCLUDED.accepted_at,"
            " report_date = EXCLUDED.report_date, items = EXCLUDED.items,"
            " is_earnings = EXCLUDED.is_earnings, title = EXCLUDED.title, url = EXCLUDED.url,"
            " session_date = EXCLUDED.session_date",
            changed,
        )
    return [f.accession_no for f in filings if f.accession_no not in known]


def replace_facts(
    conn: psycopg.Connection[Any], cik: int, facts: list[Fact], now: datetime
) -> None:
    conn.execute("DELETE FROM fundamental_facts WHERE cik = %s", (cik,))
    with conn.cursor().copy(
        "COPY fundamental_facts (cik, concept, tag, period_start, period_end, value, unit,"
        " form, fiscal_period, filed, accession_no) FROM STDIN"
    ) as copy:
        for f in facts:
            copy.write_row(
                (
                    cik,
                    f.concept,
                    f.tag,
                    f.period_start,
                    f.period_end,
                    f.value,
                    f.unit,
                    f.form,
                    f.fiscal_period,
                    f.filed,
                    f.accession_no,
                )
            )
    conn.execute(
        "UPDATE sec_companies SET facts_at = %s, needs_facts = false WHERE cik = %s", (now, cik)
    )


def mark_all_for_facts(conn: psycopg.Connection[Any], tickers: Sequence[str] | None = None) -> int:
    """Make the next runs download companyfacts again for every company (or these tickers')."""
    with conn.transaction():
        cur = conn.execute(
            "UPDATE sec_companies SET needs_facts = true WHERE %(t)s::text[] IS NULL OR cik IN"
            " (SELECT cik FROM securities WHERE ticker = ANY(%(t)s))",
            {"t": list(tickers) if tickers else None},
        )
    return cur.rowcount


def record_failure(conn: psycopg.Connection[Any], cik: int, error: str, now: datetime) -> None:
    with conn.transaction():
        conn.execute(
            "INSERT INTO sec_companies (cik, last_attempt_at, consecutive_failures, last_error)"
            " VALUES (%s, %s, 1, %s) ON CONFLICT (cik) DO UPDATE SET"
            " last_attempt_at = EXCLUDED.last_attempt_at,"
            " consecutive_failures = sec_companies.consecutive_failures + 1,"
            " last_error = EXCLUDED.last_error",
            (cik, now, error[:500]),
        )


def replace_provisional(conn: psycopg.Connection[Any], cal: SessionCalendar) -> int:
    """Re-place filings that were put on a weekday after the latest stored session."""
    if cal.latest is None:
        return 0
    rows = conn.execute(
        "SELECT accession_no, accepted_at, session_date FROM filings WHERE session_date > %s"
        " OR accepted_at > %s",
        (cal.latest, datetime.combine(cal.latest, datetime.min.time(), UTC) - timedelta(days=7)),
    ).fetchall()
    changed = [(cal.place(ts), acc) for acc, ts, d in rows if cal.place(ts) != d]
    if changed:
        with conn.cursor() as cur:
            cur.executemany("UPDATE filings SET session_date = %s WHERE accession_no = %s", changed)
    return len(changed)


def apply_to_securities(conn: psycopg.Connection[Any]) -> None:
    """SIC, sector and foreign-filer flag for every security with fetched SEC data;
    'Unclassified' for active stocks we cannot map (SPEC Appendix A: 'missing')."""
    conn.execute(
        "UPDATE securities s SET sic_code = c.sic_code, sector = sic_sector(c.sic_code),"
        " is_foreign_filer = c.is_foreign_filer, updated_at = now()"
        " FROM sec_companies c WHERE s.cik = c.cik AND c.submissions_at IS NOT NULL"
        " AND (s.sic_code IS DISTINCT FROM c.sic_code"
        "   OR s.sector IS DISTINCT FROM sic_sector(c.sic_code)"
        "   OR s.is_foreign_filer IS DISTINCT FROM c.is_foreign_filer)"
    )
    conn.execute(
        "UPDATE securities SET sector = 'Unclassified', updated_at = now()"
        " WHERE is_active AND cik IS NULL AND sector IS NULL"
    )


def run(
    conn: psycopg.Connection[Any],
    source: JsonSource,
    cfg: SecConfig,
    today: date,
    now: datetime | None = None,
) -> SecResult:
    now = now or datetime.now(UTC)
    cutoff = years_before(today, FILINGS_YEARS)
    facts_since = years_before(today, FACTS_YEARS)
    cal = load_calendar(conn)
    result = SecResult()
    targets = load_targets(conn, cfg)
    result.requested = len(targets)

    for n, cik in enumerate(targets, 1):
        state = conn.execute(
            "SELECT filings_loaded_from, facts_at, needs_facts FROM sec_companies WHERE cik = %s",
            (cik,),
        ).fetchone()
        loaded_from, facts_at, needs_facts = state if state else (None, None, True)
        try:
            company, pages = fetch_company(source, cik, cutoff, loaded_from)
            result.older_pages += pages
            with conn.transaction():
                _upsert_company(conn, company, cutoff, now)
                new = upsert_filings(conn, company.filings, cal)
                result.new_form4 += upsert_insider_refs(
                    conn, company.insider_refs, now - timedelta(days=INSIDER_DAYS)
                )
            new_set = set(new)
            result.new_filings += len(new)
            result.new_earnings += sum(
                1 for f in company.filings if f.accession_no in new_set and f.is_earnings
            )
            periodic_since = any(
                f.form_type in forms.PERIODIC_FORMS
                and (facts_at is None or f.accepted_at > facts_at)
                for f in company.filings
            )
            if needs_facts or facts_at is None or periodic_since:
                try:
                    payload = source.get_json(FACTS_URL.format(cik=cik))
                    facts = parse_companyfacts(payload, since=facts_since)
                except Exception as exc:
                    if not _is_not_found(exc):
                        raise
                    facts = []  # no XBRL facts for this registrant
                with conn.transaction():
                    replace_facts(conn, cik, facts, now)
                result.facts_fetched += 1
                result.facts_rows += len(facts)
            result.updated += 1
        except Exception as exc:  # one company must not stop the night
            if conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
                conn.rollback()
            msg = f"{type(exc).__name__}: {exc}"
            log.warning("CIK %s failed: %s", cik, msg)
            result.failed[cik] = msg
            record_failure(conn, cik, msg, now)
        if n % 100 == 0:
            log.info("SEC: %d/%d companies", n, len(targets))

    with conn.transaction():
        replace_provisional(conn, cal)
        apply_to_securities(conn)

    result.foreign_filers = _count(
        conn, "SELECT count(*) FROM securities WHERE is_active AND is_foreign_filer"
    )
    result.spacs_by_sic = _tickers(
        conn,
        "SELECT s.ticker FROM securities s JOIN sec_companies c USING (cik)"
        " WHERE s.is_active AND c.sic_code = %s ORDER BY 1",
        (SIC_BLANK_CHECK,),
    )
    result.funds_by_ncsr = _tickers(
        conn,
        "SELECT s.ticker FROM securities s JOIN sec_companies c USING (cik)"
        " WHERE s.is_active AND c.files_ncsr ORDER BY 1",
    )
    return result


def _count(conn: psycopg.Connection[Any], query: str) -> int:
    row = conn.execute(query).fetchone()
    return int(row[0]) if row else 0


def _tickers(conn: psycopg.Connection[Any], query: str, params: tuple[Any, ...] = ()) -> list[str]:
    return [r[0] for r in conn.execute(query, params)]
