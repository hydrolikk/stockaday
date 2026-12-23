"""What the weekly article is written from (SPEC §5.7): only data we store. Two or three of the
week's stocks of the day, each with its moves over the last one to twelve months against its
sector and the S&P 500, its ratios against its sector's, its revenue and profit, its filings and
headlines over the last six months, and the same for its competitors: the companies in its SEC
industry and the stocks that move most like it, plus the ones that move least like it. When a
stock was featured plays no part: the article is about the companies, not the calendar.
Headlines are titles only, never article text (§1)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import psycopg

from jobs.prices.service import BENCHMARK

WINDOWS = (("1 month", 21), ("3 months", 63), ("6 months", 126), ("1 year", 252))  # sessions
FOCUS = 3  # stocks of the week the article analyses
COMPETITORS = 4  # same SEC industry, largest first
ALIKE = 4  # most correlated once the market is taken out (then raw), not already listed
OPPOSITES = 3  # least correlated
PICK_HEADLINES, PICK_HEADLINE_DAYS = 40, 183
PICK_FILINGS, PICK_FILING_DAYS = 12, 183
PEER_HEADLINES, PEER_HEADLINE_DAYS = 6, 120
PEER_FILINGS, PEER_FILING_DAYS = 4, 120
# The ratios shown, from the analytics card (TTM, last fiscal year, sector median).
RATIOS = (
    ("gross_margin", "Gross margin", True),
    ("operating_margin", "Operating margin", True),
    ("net_margin", "Net margin", True),
    ("roe", "Return on equity", True),
    ("debt_ratio", "Liabilities / assets", True),
    ("interest_coverage", "Interest coverage (x)", False),
    ("current_ratio", "Current ratio (x)", False),
    ("price_to_book", "Price / book (x)", False),
)


@dataclass
class Move:
    label: str
    stock: float | None
    sector: float | None
    market: float | None


@dataclass
class Ratio:
    label: str
    pct: bool  # shown as a percentage
    ttm: float | None
    fy: float | None
    sector_median: float | None
    percentile: float | None  # of the last fiscal year among the sector's companies


@dataclass
class Period:
    kind: str  # TTM or FY
    end: date
    revenue: float | None
    net_income: float | None


@dataclass
class Company:
    security_id: int
    ticker: str
    name: str
    sector: str | None
    industry: str | None
    exchange: str = "NYSE"
    market_cap: float | None = None
    pe_ttm: float | None = None
    beta: float | None = None
    drawdown: float | None = None  # below the 5-year high
    earnings_move: float | None = None  # mean absolute market-adjusted move on earnings days
    earnings_n: int | None = None
    moves: list[Move] = field(default_factory=list)
    ratios: list[Ratio] = field(default_factory=list)
    periods: list[Period] = field(default_factory=list)
    headlines: list[tuple[date, str, str]] = field(default_factory=list)  # session, source, title
    filings: list[tuple[date, str]] = field(default_factory=list)

    def excess(self) -> float:
        """The largest gap with the S&P 500 over three or six months: how much of a story the
        stock has to tell."""
        gaps = [
            abs(m.stock - m.market)
            for m in self.moves
            if m.label in ("3 months", "6 months") and m.stock is not None and m.market is not None
        ]
        return max(gaps, default=0.0)


@dataclass
class Peer:
    company: Company
    why: str  # same industry, moves alike, moves alike with the market
    rho: float | None = None


@dataclass
class Opposite:
    ticker: str
    name: str
    sector: str | None
    exchange: str
    rho: float
    moves: list[Move] = field(default_factory=list)


@dataclass
class Focus:
    company: Company
    peers: list[Peer] = field(default_factory=list)
    opposites: list[Opposite] = field(default_factory=list)


@dataclass
class Week:
    start: date  # Monday
    end: date  # the last session on or before the run date
    market: list[Move] = field(default_factory=list)  # the S&P 500 (stock field)
    sectors: list[tuple[str, float | None, float | None]] = field(default_factory=list)  # 3m, 6m
    picks: list[tuple[str, str]] = field(default_factory=list)  # every pick of the week
    focus: list[Focus] = field(default_factory=list)

    def tickers(self) -> list[str]:
        seen = [t for t, _ in self.picks]
        for f in self.focus:
            seen += [p.company.ticker for p in f.peers] + [o.ticker for o in f.opposites]
        return list(dict.fromkeys(seen))

    def record(self) -> dict[str, Any]:
        """Stored with the draft, so what it was written from can be checked later."""
        return {
            "week_start": self.start.isoformat(),
            "week_end": self.end.isoformat(),
            "picks": [t for t, _ in self.picks],
            "focus": [f.company.ticker for f in self.focus],
            "peers": {f.company.ticker: [p.company.ticker for p in f.peers] for f in self.focus},
            "headlines": sum(
                len(f.company.headlines) + sum(len(p.company.headlines) for p in f.peers)
                for f in self.focus
            ),
        }


def _one(conn: psycopg.Connection[Any], query: str, *args: object) -> Any:
    row = conn.execute(query, args).fetchone()
    return row[0] if row else None


def _num(v: Any) -> float | None:
    return None if v is None else float(v)


class _Dates:
    """The start date of each window, counted in S&P 500 sessions back from the last one."""

    def __init__(self, conn: psycopg.Connection[Any], end: date) -> None:
        self.end = end
        self.start: dict[str, date | None] = {}
        for label, n in WINDOWS:
            self.start[label] = _one(
                conn,
                "SELECT session_date FROM benchmark_prices WHERE symbol = %s"
                " AND session_date <= %s ORDER BY session_date DESC OFFSET %s LIMIT 1",
                BENCHMARK,
                end,
                n,
            )


_CLOSE = (
    "SELECT close FROM daily_prices WHERE security_id = %s AND session_date <= %s"
    " ORDER BY session_date DESC LIMIT 1"
)
_SECTOR = (
    "SELECT level FROM sector_index WHERE sector = %s AND session_date <= %s"
    " ORDER BY session_date DESC LIMIT 1"
)
_BENCH = (
    "SELECT close FROM benchmark_prices WHERE symbol = %s AND session_date <= %s"
    " ORDER BY session_date DESC LIMIT 1"
)


def _change(conn: psycopg.Connection[Any], query: str, key: object, d0: date, d1: date) -> Any:
    a, b = _one(conn, query, key, d0), _one(conn, query, key, d1)
    return None if not a or b is None else float(b) / float(a) - 1


def _moves(
    conn: psycopg.Connection[Any], dates: _Dates, sid: int | None, sector: str | None
) -> list[Move]:
    listed = (
        _one(conn, "SELECT min(session_date) FROM daily_prices WHERE security_id = %s", sid)
        if sid is not None
        else None
    )
    out = []
    for label, _ in WINDOWS:
        d0 = dates.start[label]
        if d0 is None:
            out.append(Move(label, None, None, None))
            continue
        stock = (
            _change(conn, _CLOSE, sid, d0, dates.end)
            if sid is not None and listed is not None and listed <= d0
            else None
        )
        out.append(
            Move(
                label,
                stock,
                _change(conn, _SECTOR, sector, d0, dates.end) if sector else None,
                _change(conn, _BENCH, BENCHMARK, d0, dates.end),
            )
        )
    return out


def _company(conn: psycopg.Connection[Any], dates: _Dates, sid: int, full: bool) -> Company | None:
    row = conn.execute(
        "SELECT s.ticker, s.name, s.sector, c.sic_description, s.cik, k.market_cap, k.pe_ttm,"
        " a.metrics, s.exchange FROM securities s LEFT JOIN sec_companies c ON c.cik = s.cik"
        " LEFT JOIN key_stats k ON k.security_id = s.security_id"
        " LEFT JOIN analytics_latest a ON a.security_id = s.security_id"
        " WHERE s.security_id = %s",
        (sid,),
    ).fetchone()
    if row is None:
        return None
    ticker, name, sector, industry, cik, cap, pe, metrics, exchange = row
    c = Company(sid, ticker, name, sector, industry, exchange, _num(cap), _num(pe))
    m = metrics or {}
    vol = m.get("volatility") or {}
    if vol.get("status") == "ok":
        c.beta = _num(vol.get("beta"))
    if (m.get("drawdown") or {}).get("status") == "ok":
        c.drawdown = _num(m["drawdown"].get("current"))
    er = m.get("earnings") or {}
    if er.get("status") == "ok":
        c.earnings_move, c.earnings_n = _num(er.get("mean_abs_ar")), er.get("n")
    c.moves = _moves(conn, dates, sid, sector)
    c.ratios = _ratios(m.get("ratios") or {})
    if cik is not None:
        c.periods = _periods(conn, cik)
    days = (PICK_HEADLINE_DAYS, PICK_HEADLINES) if full else (PEER_HEADLINE_DAYS, PEER_HEADLINES)
    c.headlines = [
        (r[0], r[1], r[2])
        for r in conn.execute(
            "SELECT session_date, source, headline FROM news_articles WHERE security_id = %s"
            " AND session_date BETWEEN %s AND %s ORDER BY published_at DESC LIMIT %s",
            (sid, dates.end - timedelta(days=days[0]), dates.end, days[1]),
        )
    ]
    if cik is not None:
        fdays = (PICK_FILING_DAYS, PICK_FILINGS) if full else (PEER_FILING_DAYS, PEER_FILINGS)
        c.filings = [
            (r[0], r[1])
            for r in conn.execute(
                "SELECT session_date, title FROM filings WHERE cik = %s AND NOT is_amendment"
                " AND session_date BETWEEN %s AND %s ORDER BY accepted_at DESC LIMIT %s",
                (cik, dates.end - timedelta(days=fdays[0]), dates.end, fdays[1]),
            )
        ]
    return c


def _ratios(card: dict[str, Any]) -> list[Ratio]:
    if card.get("status") != "ok":
        return []
    kinds = [p.get("kind") for p in card.get("periods") or []]
    i_ttm = kinds.index("TTM") if "TTM" in kinds else None
    i_fy = kinds.index("FY") if "FY" in kinds else None
    values = card.get("values") or {}
    sector = card.get("sector") or {}

    def at(rid: str, i: int | None) -> float | None:
        vs = values.get(rid) or []
        if i is None or i >= len(vs) or not vs[i] or vs[i][1] != "ok":
            return None
        return _num(vs[i][0])

    out = []
    for rid, label, pct in RATIOS:
        med = sector.get(rid) or [None, 0, None]
        r = Ratio(label, pct, at(rid, i_ttm), at(rid, i_fy), _num(med[0]), _num(med[2]))
        if r.ttm is not None or r.fy is not None:
            out.append(r)
    return out


def _periods(conn: psycopg.Connection[Any], cik: int) -> list[Period]:
    rows = conn.execute(
        "(SELECT period_kind, period_end, items FROM financial_statements"
        "  WHERE cik = %s AND period_kind = 'TTM' ORDER BY period_end DESC LIMIT 1)"
        " UNION ALL (SELECT period_kind, period_end, items FROM financial_statements"
        "  WHERE cik = %s AND period_kind = 'FY' ORDER BY period_end DESC LIMIT 2)",
        (cik, cik),
    ).fetchall()
    return [
        Period(k, e, _num((items or {}).get("revenue")), _num((items or {}).get("net_income")))
        for k, e, items in rows
    ]


def _peers(conn: psycopg.Connection[Any], dates: _Dates, c: Company) -> Focus:
    f = Focus(c)
    metrics = _one(
        conn, "SELECT metrics FROM analytics_latest WHERE security_id = %s", c.security_id
    )
    corr = (metrics or {}).get("correlation") or {}
    ok = corr.get("status") == "ok"
    raw = (corr.get("raw") or {}) if ok else {}
    adjusted = (corr.get("adjusted") or {}) if ok else {}
    rho_of = {int(r[0]): float(r[2]) for r in raw.get("most") or []}

    same = conn.execute(
        "SELECT s.security_id FROM securities s JOIN sec_companies c ON c.cik = s.cik"
        " JOIN sec_companies me ON me.sic_code = c.sic_code"
        " JOIN securities m ON m.cik = me.cik AND m.security_id = %s"
        " LEFT JOIN key_stats k ON k.security_id = s.security_id"
        " WHERE s.is_active AND s.cik IS DISTINCT FROM m.cik"
        " ORDER BY k.market_cap DESC NULLS LAST, s.ticker LIMIT %s",
        (c.security_id, COMPETITORS),
    ).fetchall()
    taken = {c.security_id}
    for (sid,) in same:
        p = _company(conn, dates, sid, full=False)
        if p:
            f.peers.append(Peer(p, "same SEC industry", rho_of.get(sid)))
            taken.add(sid)

    alike = [
        (r, "moves most like it once the S&P 500's move is taken out")
        for r in adjusted.get("most") or []
    ] + [(r, "moves most like it") for r in raw.get("most") or []]
    n = 0
    for (sid, _t, rho, _obs), why in alike:
        if n >= ALIKE:
            break
        if int(sid) in taken:
            continue
        p = _company(conn, dates, int(sid), full=False)
        if p:
            f.peers.append(Peer(p, why, float(rho)))
            taken.add(int(sid))
            n += 1
    for sid, _t, rho, _obs in (raw.get("least") or [])[:OPPOSITES]:
        row = conn.execute(
            "SELECT ticker, name, sector, exchange FROM securities WHERE security_id = %s",
            (sid,),
        ).fetchone()
        if row:
            mv = _moves(conn, dates, int(sid), row[2])
            f.opposites.append(Opposite(row[0], row[1], row[2], row[3], float(rho), mv))
    return f


def choose(companies: list[Company], n: int = FOCUS) -> list[Company]:
    """The stocks with the most to explain (the biggest gap with the S&P 500 over three or six
    months), from different sectors where possible."""
    ranked = sorted(companies, key=lambda c: (-c.excess(), c.ticker))
    out: list[Company] = []
    sectors: set[str | None] = set()
    for c in ranked:
        if len(out) < n and c.sector not in sectors:
            out.append(c)
            sectors.add(c.sector)
    for c in ranked:
        if len(out) < n and c not in out:
            out.append(c)
    return out


def load(conn: psycopg.Connection[Any], today: date) -> Week | None:
    """The week (Monday to Sunday) that holds `today`, or that ends on it; None before any
    benchmark price."""
    end = _one(
        conn,
        "SELECT max(session_date) FROM benchmark_prices WHERE symbol = %s AND session_date <= %s",
        BENCHMARK,
        today,
    )
    if end is None:
        return None
    start = today - timedelta(days=today.weekday())
    dates = _Dates(conn, end)
    w = Week(start, end)
    w.market = _moves(conn, dates, None, None)
    for (sector,) in conn.execute(
        "SELECT DISTINCT sector FROM sector_index WHERE session_date = %s ORDER BY 1", (end,)
    ).fetchall():
        mv = {m.label: m.sector for m in _moves(conn, dates, None, sector)}
        w.sectors.append((sector, mv.get("3 months"), mv.get("6 months")))
    w.sectors.sort(key=lambda s: -(s[2] if s[2] is not None else -9))

    companies = []
    for ticker, name, sid in conn.execute(
        "SELECT s.ticker, s.name, p.security_id FROM stock_of_the_day p"
        " JOIN securities s USING (security_id)"
        " WHERE p.pick_date BETWEEN %s AND %s ORDER BY p.pick_date",
        (start, min(today, start + timedelta(days=6))),
    ).fetchall():
        w.picks.append((ticker, name))
        c = _company(conn, dates, sid, full=True)
        if c and any(m.stock is not None for m in c.moves):
            companies.append(c)
    w.focus = [_peers(conn, dates, c) for c in choose(companies)]
    return w


# --- rendering ------------------------------------------------------------------------------


def _pct(v: float | None) -> str:
    return "n/a" if v is None else f"{v * 100:+.1f}%"


def _money(v: float | None) -> str:
    if v is None:
        return "n/a"
    a = abs(v)
    s = f"${a / 1e9:,.1f} billion" if a >= 1e9 else f"${a / 1e6:,.0f} million"
    return "-" + s if v < 0 else s


def _ratio(v: float | None, pct: bool) -> str:
    if v is None:
        return "n/a"
    return f"{v * 100:.1f}%" if pct else f"{v:.2f}"


def _company_lines(c: Company, full: bool) -> list[str]:
    head = f"{c.name} ({c.exchange}: {c.ticker}), link /stock/{c.ticker}"
    lines = [
        head,
        f"Sector: {c.sector or 'unknown'}; SEC industry: {c.industry or 'unknown'}",
    ]
    bits = []
    if c.market_cap:
        bits.append(f"market cap {_money(c.market_cap)}")
    if c.pe_ttm:
        bits.append(f"P/E (TTM) {c.pe_ttm:.1f}")
    if c.beta is not None:
        bits.append(f"beta {c.beta:.2f}")
    if c.drawdown is not None:
        bits.append(f"{abs(c.drawdown) * 100:.0f}% below its 5-year high")
    if bits:
        lines.append("Key stats: " + ", ".join(bits))
    lines.append("Price change (stock / its sector, equal-weighted / S&P 500):")
    lines += [
        f"- {m.label}: {_pct(m.stock)} / {_pct(m.sector)} / {_pct(m.market)}" for m in c.moves
    ]
    if c.periods:
        lines.append("Revenue and net income:")
        lines += [
            f"- {p.kind} ended {p.end.isoformat()}: revenue {_money(p.revenue)},"
            f" net income {_money(p.net_income)}"
            for p in c.periods
        ]
    if c.ratios:
        lines.append("Ratios (TTM / last fiscal year / sector median; percentile in sector):")
        for r in c.ratios:
            pct = "" if r.percentile is None else f"; percentile {r.percentile * 100:.0f}"
            lines.append(
                f"- {r.label}: {_ratio(r.ttm, r.pct)} / {_ratio(r.fy, r.pct)} /"
                f" {_ratio(r.sector_median, r.pct)}{pct}"
            )
    if full and c.earnings_move is not None:
        lines.append(
            f"Typical move on earnings days, market taken out: {c.earnings_move * 100:.1f}%"
            f" (over {c.earnings_n} reports)"
        )
    days = PICK_FILING_DAYS if full else PEER_FILING_DAYS
    lines.append(f"SEC filings in the last {days} days, newest first:")
    lines += [f"- {d.isoformat()}: {t}" for d, t in c.filings] or ["- none"]
    days = PICK_HEADLINE_DAYS if full else PEER_HEADLINE_DAYS
    lines.append(f"News headlines in the last {days} days, newest first (titles only):")
    lines += [f"- {d.isoformat()} ({src}): {h}" for d, src, h in c.headlines] or ["- none"]
    return lines


def render(w: Week) -> str:
    """The facts block of the prompt, as plain text."""
    lines = [f"Prices as of the close on {w.end.isoformat()}.", "", "S&P 500:"]
    lines += [f"- {m.label}: {_pct(m.market)}" for m in w.market]
    lines += ["", "Sectors (equal-weighted indexes of our stocks), 3 months / 6 months:"]
    lines += [f"- {s}: {_pct(a)} / {_pct(b)}" for s, a, b in w.sectors] or ["- n/a"]
    lines += [
        "",
        "Stocks featured on the site this week: "
        + (", ".join(f"{n} ({t})" for t, n in w.picks) or "none"),
    ]
    for i, f in enumerate(w.focus, 1):
        lines += ["", f"# Stock {i} to analyse", *_company_lines(f.company, full=True)]
        for p in f.peers:
            rho = "" if p.rho is None else f", correlation of daily returns {p.rho:.2f}"
            lines += ["", f"## Peer of {f.company.ticker} ({p.why}{rho})"]
            lines += _company_lines(p.company, full=False)
        if f.opposites:
            lines += ["", f"## Stocks that move least like {f.company.ticker} (last year)"]
            for o in f.opposites:
                mv = {m.label: m.stock for m in o.moves}
                lines.append(
                    f"- {o.name} ({o.exchange}: {o.ticker}, link /stock/{o.ticker}),"
                    f" {o.sector or 'unknown'},"
                    f" correlation {o.rho:.2f}: 3 months {_pct(mv.get('3 months'))},"
                    f" 6 months {_pct(mv.get('6 months'))}"
                )
    return "\n".join(lines)
