"""What the summary is written from (SPEC §6.5): only data we store, plus the business section of
the company's latest annual report. Never article text: headlines only (§1)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import psycopg
from jobs.prices.service import BENCHMARK

HEADLINE_DAYS = 90
MAX_HEADLINES = 60
FILING_DAYS = 120
MAX_FILINGS = 20
WINDOWS = (("1 month", 21), ("3 months", 63), ("1 year", 252))  # trading sessions
ANNUAL_FORMS = ("10-K", "20-F", "40-F")


@dataclass
class Move:
    label: str
    stock: float | None
    sector: float | None
    market: float | None


@dataclass
class AnnualReport:
    accession_no: str
    form: str
    report_date: date | None
    url: str


@dataclass
class Inputs:
    security_id: int
    ticker: str
    name: str
    sector: str | None
    industry: str | None  # the SEC's SIC description
    is_foreign_filer: bool
    as_of_session: date
    exchange: str = "NYSE"
    last_close: float | None = None
    market_cap: float | None = None
    pe_ttm: float | None = None
    high_52w: float | None = None
    low_52w: float | None = None
    moves: list[Move] = field(default_factory=list)
    ytd_percentile: float | None = None  # vs sector peers, from analytics
    drawdown: float | None = None  # current, from the 5-year peak
    # article_id, session date, source, headline
    headlines: list[tuple[int, date, str, str]] = field(default_factory=list)
    filings: list[tuple[date, str]] = field(default_factory=list)
    annual: AnnualReport | None = None
    business_text: str | None = None

    def record(self) -> dict[str, Any]:
        """What was used, stored with the summary so it can be checked later."""
        return {
            "as_of_session": self.as_of_session.isoformat(),
            "headline_ids": [h[0] for h in self.headlines],
            "filings": len(self.filings),
            "annual_report": self.annual.accession_no if self.annual else None,
            "business_chars": len(self.business_text or ""),
        }


def load(conn: psycopg.Connection[Any], security_id: int) -> Inputs | None:
    """None when the stock has no price yet (nothing to say about its moves)."""
    row = conn.execute(
        "SELECT s.ticker, s.name, s.sector, c.sic_description, s.is_foreign_filer, s.cik,"
        " (SELECT max(session_date) FROM daily_prices d WHERE d.security_id = s.security_id),"
        " s.exchange"
        " FROM securities s LEFT JOIN sec_companies c ON c.cik = s.cik"
        " WHERE s.security_id = %s",
        (security_id,),
    ).fetchone()
    if row is None or row[6] is None:
        return None
    ticker, name, sector, industry, foreign, cik, as_of, exchange = row
    x = Inputs(security_id, ticker, name, sector, industry, foreign, as_of, exchange)

    ks = conn.execute(
        "SELECT last_close, market_cap, pe_ttm, high_52w, low_52w FROM key_stats"
        " WHERE security_id = %s",
        (security_id,),
    ).fetchone()
    if ks:
        x.last_close, x.market_cap, x.pe_ttm, x.high_52w, x.low_52w = ks

    a = conn.execute(
        "SELECT metrics FROM analytics_latest WHERE security_id = %s", (security_id,)
    ).fetchone()
    if a:
        m = a[0]
        if m.get("ytd", {}).get("status") == "ok":
            x.ytd_percentile = m["ytd"].get("percentile")
        if m.get("drawdown", {}).get("status") == "ok":
            x.drawdown = m["drawdown"].get("current")

    x.moves = [_move(conn, x, label, n) for label, n in WINDOWS]
    x.headlines = [
        (int(r[0]), r[1], r[2], r[3])
        for r in conn.execute(
            "SELECT article_id, session_date, source, headline FROM news_articles"
            " WHERE security_id = %s AND session_date > %s"
            " ORDER BY published_at DESC LIMIT %s",
            (security_id, as_of - timedelta(days=HEADLINE_DAYS), MAX_HEADLINES),
        )
    ]
    if cik is not None:
        x.filings = [
            (r[0], r[1])
            for r in conn.execute(
                "SELECT session_date, title FROM filings WHERE cik = %s AND NOT is_amendment"
                " AND session_date > %s ORDER BY accepted_at DESC LIMIT %s",
                (cik, as_of - timedelta(days=FILING_DAYS), MAX_FILINGS),
            )
        ]
        ar = conn.execute(
            "SELECT accession_no, form_type, report_date, url FROM filings"
            " WHERE cik = %s AND form_type = ANY(%s) ORDER BY accepted_at DESC LIMIT 1",
            (cik, list(ANNUAL_FORMS)),
        ).fetchone()
        if ar:
            x.annual = AnnualReport(*ar)
    return x


def _move(conn: psycopg.Connection[Any], x: Inputs, label: str, sessions: int) -> Move:
    """Price change over the last `sessions` sessions: the stock (stored closes are already
    split-adjusted; dividends left out), its sector's equal-weighted index and the S&P 500."""
    start = conn.execute(
        "SELECT session_date FROM benchmark_prices WHERE symbol = %s AND session_date <= %s"
        " ORDER BY session_date DESC OFFSET %s LIMIT 1",
        (BENCHMARK, x.as_of_session, sessions),
    ).fetchone()
    if start is None:
        return Move(label, None, None, None)
    d0, d1 = start[0], x.as_of_session
    stock = _change(
        conn,
        "SELECT close FROM daily_prices WHERE security_id = %s AND session_date <= %s"
        " ORDER BY session_date DESC LIMIT 1",
        x.security_id,
        d0,
        d1,
        first_session=True,
    )
    sector = (
        _change(
            conn,
            "SELECT level FROM sector_index WHERE sector = %s AND session_date <= %s"
            " ORDER BY session_date DESC LIMIT 1",
            x.sector,
            d0,
            d1,
        )
        if x.sector
        else None
    )
    market = _change(
        conn,
        "SELECT close FROM benchmark_prices WHERE symbol = %s AND session_date <= %s"
        " ORDER BY session_date DESC LIMIT 1",
        BENCHMARK,
        d0,
        d1,
    )
    return Move(label, stock, sector, market)


def _change(
    conn: psycopg.Connection[Any],
    query: str,
    key: object,
    d0: date,
    d1: date,
    first_session: bool = False,
) -> float | None:
    a = conn.execute(query, (key, d0)).fetchone()
    b = conn.execute(query, (key, d1)).fetchone()
    if not a or not b or not a[0]:
        return None
    if first_session:  # a stock listed after d0 has no close on or before it
        listed = conn.execute(
            "SELECT min(session_date) FROM daily_prices WHERE security_id = %s", (key,)
        ).fetchone()
        if listed and listed[0] and listed[0] > d0:
            return None
    return float(b[0]) / float(a[0]) - 1


def render(x: Inputs, today: date) -> str:
    """The facts block of the prompt, as plain text."""
    pct = lambda v: "n/a" if v is None else f"{v * 100:+.1f}%"  # noqa: E731
    lines = [
        f"Company: {x.name} ({x.exchange}: {x.ticker})",
        f"Sector: {x.sector or 'unknown'}; SEC industry: {x.industry or 'unknown'}",
        f"Foreign issuer (files 20-F/40-F): {'yes' if x.is_foreign_filer else 'no'}",
        f"Today: {today.isoformat()}; prices as of the close on {x.as_of_session.isoformat()}",
    ]
    if x.last_close is not None:
        lines.append(f"Last close: ${x.last_close:,.2f}")
    if x.market_cap:
        cap = x.market_cap
        text = f"${cap / 1e9:,.1f} billion" if cap >= 1e9 else f"${cap / 1e6:,.0f} million"
        lines.append(f"Market cap: {text}")
    if x.pe_ttm:
        lines.append(f"P/E (trailing 12 months): {x.pe_ttm:.1f}")
    if x.high_52w and x.low_52w:
        lines.append(f"52-week range: ${x.low_52w:,.2f} to ${x.high_52w:,.2f}")
    if x.drawdown is not None:
        lines.append(f"Below its 5-year high: {x.drawdown * 100:.1f}%")
    if x.ytd_percentile is not None:
        lines.append(f"Year-to-date return percentile among sector peers: {x.ytd_percentile:.0f}")
    lines += ["", "Price change (stock / its sector, equal-weighted / S&P 500):"]
    lines += [f"- {m.label}: {pct(m.stock)} / {pct(m.sector)} / {pct(m.market)}" for m in x.moves]
    lines += ["", f"SEC filings in the last {FILING_DAYS} days, newest first:"]
    lines += [f"- {d.isoformat()}: {t}" for d, t in x.filings] or ["- none"]
    lines += ["", f"News headlines in the last {HEADLINE_DAYS} days, newest first:"]
    lines += [f"- {d.isoformat()} ({src}): {h}" for _, d, src, h in x.headlines] or ["- none"]
    if x.business_text:
        assert x.annual is not None
        when = f" for the period ended {x.annual.report_date}" if x.annual.report_date else ""
        lines += [
            "",
            f"From the business section of its latest {x.annual.form}{when}:",
            "<business_section>",
            x.business_text,
            "</business_section>",
        ]
    return "\n".join(lines)
