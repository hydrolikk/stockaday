"""The weekly blog draft (SPEC §5.7): the week's facts, the prompt, cleaning the reply and the
run. No network: the Claude call is a fake."""

from __future__ import annotations

import json
import time
from datetime import date, timedelta
from typing import Any

import psycopg
import pytest

from jobs import db
from jobs.blog import facts, service
from jobs.summary.service import JsonReply, ResearchReply

SUNDAY = date(2026, 12, 13)  # the job runs on Sundays
FRIDAY = date(2026, 12, 11)  # the week's last session


def sessions(last: date, n: int) -> list[date]:
    out: list[date] = []
    d = last
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return out[::-1]


def seed(conn: psycopg.Connection[Any]) -> None:
    days = sessions(FRIDAY, 300)
    recent = set(days[-63:])  # the last three months
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen) VALUES"
        " (1, 'SBC', 'Sample Beverage Co', 21344, 'Consumer Staples', '2020-01-01'),"
        " (2, 'RIV', 'Rival Drinks', 22, 'Consumer Staples', '2020-01-01'),"
        " (3, 'ALK', 'Alike Foods', 33, 'Consumer Staples', '2020-01-01'),"
        " (4, 'OPP', 'Opposite Mining', 44, 'Materials', '2020-01-01'),"
        " (5, 'BIG', 'Big Bank Corp', 55, 'Financials', '2020-01-01'),"
        " (6, 'OLD', 'Old Pick Inc', 66, 'Materials', '2020-01-01')"
    )
    conn.execute("UPDATE securities SET exchange = 'Nasdaq' WHERE ticker IN ('RIV', 'OPP')")
    conn.execute(
        "INSERT INTO sec_companies (cik, sic_code, sic_description) VALUES"
        " (21344, 2086, 'Bottled & Canned Soft Drinks'),"
        " (22, 2086, 'Bottled & Canned Soft Drinks'),"
        " (33, 2000, 'Food and Kindred Products'), (44, 1000, 'Metal Mining'),"
        " (55, 6022, 'State Commercial Banks'), (66, 1000, 'Metal Mining')"
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO benchmark_prices (symbol, session_date, close) VALUES ('^GSPC', %s, %s)",
            [(d, 5250.0 if d in recent else 5000.0) for d in days],
        )
        for sector, up in (("Consumer Staples", 102.0), ("Financials", 101.0), ("Materials", 95.0)):
            cur.executemany(
                "INSERT INTO sector_index (sector, session_date, level, n_constituents)"
                " VALUES (%s, %s, %s, 40)",
                [(sector, d, up if d in recent else 100.0) for d in days],
            )
        # Over three months: SBC +30%, RIV +4%, ALK +10%, OPP -10%, BIG +6%, OLD flat.
        for sid, start, end in (
            (1, 50.0, 65.0),
            (2, 25.0, 26.0),
            (3, 10.0, 11.0),
            (4, 20.0, 18.0),
            (5, 100.0, 106.0),
            (6, 5.0, 5.0),
        ):
            cur.executemany(
                "INSERT INTO daily_prices (security_id, session_date, open, high, low, close,"
                " volume) VALUES (%s, %s, 1, 1, 1, %s, 1000)",
                [(sid, d, end if d in recent else start) for d in days],
            )
    conn.execute(
        "INSERT INTO key_stats (security_id, as_of_session, last_close, market_cap, pe_ttm,"
        " fundamentals_status) VALUES"
        " (1, %(f)s, 65, 30e9, 21.5, 'ok'), (2, %(f)s, 26, 50e9, 18, 'ok'),"
        " (3, %(f)s, 11, 5e9, NULL, 'ok'), (4, %(f)s, 18, 5e9, NULL, 'ok'),"
        " (5, %(f)s, 106, 90e9, NULL, 'ok'), (6, %(f)s, 5, 1e9, NULL, 'ok')",
        {"f": FRIDAY},
    )
    metrics = {
        "volatility": {"status": "ok", "beta": 0.61},
        "earnings": {"status": "ok", "n": 8, "mean_abs_ar": 0.034},
        "drawdown": {"status": "ok", "current": -0.05},
        "correlation": {
            "status": "ok",
            "raw": {
                "most": [[2, "RIV", 0.71, 252], [3, "ALK", 0.66, 252]],
                "least": [[4, "OPP", -0.31, 252]],
            },
            "adjusted": {
                "most": [[3, "ALK", 0.52, 252], [2, "RIV", 0.5, 252]],
                "least": [[4, "OPP", -0.2, 252]],
            },
        },
        "ratios": {
            "status": "ok",
            "periods": [
                {"kind": "TTM", "end": "2026-09-30", "fiscal_year": 2026},
                {"kind": "FY", "end": "2025-12-31", "fiscal_year": 2025},
            ],
            "values": {
                "operating_margin": [[0.22, "ok", None], [0.2, "ok", None]],
                "roe": [[None, "na", "negative_equity"], [0.4, "ok", None]],
            },
            "sector": {"operating_margin": [0.12, 40, 0.9]},
        },
    }
    conn.execute(
        "INSERT INTO analytics_latest (security_id, as_of_session, metrics, series)"
        " VALUES (1, %s, %s, '{}')",
        (FRIDAY, json.dumps(metrics)),
    )
    conn.execute(
        "INSERT INTO financial_statements (cik, period_kind, period_start, period_end, fiscal_year,"
        " filed, items, sources) VALUES"
        " (21344, 'TTM', '2025-10-01', '2026-09-30', 2026, '2026-10-30',"
        "  '{\"revenue\": 12.5e9, \"net_income\": 2.1e9}', '{}'),"
        " (21344, 'FY', '2025-01-01', '2025-12-31', 2025, '2026-02-20',"
        "  '{\"revenue\": 11e9, \"net_income\": 1.8e9}', '{}'),"
        " (21344, 'FY', '2024-01-01', '2024-12-31', 2024, '2025-02-20',"
        "  '{\"revenue\": 10e9, \"net_income\": 1.5e9}', '{}'),"
        " (21344, 'FY', '2023-01-01', '2023-12-31', 2023, '2024-02-20',"
        "  '{\"revenue\": 9e9, \"net_income\": 1.2e9}', '{}')"
    )
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " ('2026-12-09', 1, 'random'), ('2026-12-10', 5, 'random'),"
        " ('2026-12-01', 6, 'random')"
    )
    conn.execute(
        "INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,"
        " headline_key, source, url, session_date) VALUES"
        " (1, 'finnhub', 'a', '2026-12-10 14:00Z', 'Sample Beverage raises its outlook',"
        "  'k1', 'Daily Ledger', 'https://news.example.com/1', '2026-12-10'),"
        " (1, 'finnhub', 'b', '2026-10-20 14:00Z', 'Sample Beverage wins shelf space',"
        "  'k2', 'Daily Ledger', 'https://news.example.com/2', '2026-10-20'),"
        " (1, 'finnhub', 'c', '2026-01-20 14:00Z', 'A headline from last winter',"
        "  'k3', 'Daily Ledger', 'https://news.example.com/3', '2026-01-20'),"
        " (2, 'finnhub', 'd', '2026-11-08 14:00Z', 'Rival Drinks loses a contract',"
        "  'k4', 'Ore Wire', 'https://news.example.com/4', '2026-11-08')"
    )
    conn.execute(
        "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
        " report_date, items, is_earnings, title, url, session_date) VALUES"
        " ('0002', 21344, '8-K', false, '2026-10-28 12:00Z', NULL, '{2.02}', true,"
        "  '8-K — Earnings release (Item 2.02)', 'https://www.sec.gov/x', '2026-10-28')"
    )


def test_the_week(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    w = facts.load(conn, SUNDAY)
    assert w is not None
    assert (w.start, w.end) == (date(2026, 12, 7), FRIDAY)
    assert [t for t, _ in w.picks] == ["SBC", "BIG"]  # OLD was picked the week before
    three = next(m for m in w.market if m.label == "3 months")
    assert three.market == pytest.approx(0.05)
    # SBC beat the market by 25 points over three months, BIG by 1: SBC comes first.
    assert [f.company.ticker for f in w.focus] == ["SBC", "BIG"]
    sbc = w.focus[0]
    c = sbc.company
    assert c.industry == "Bottled & Canned Soft Drinks"
    m3 = next(m for m in c.moves if m.label == "3 months")
    assert (m3.stock, m3.sector, m3.market) == (
        pytest.approx(0.30),
        pytest.approx(0.02),
        pytest.approx(0.05),
    )
    assert [p.kind for p in c.periods] == ["TTM", "FY", "FY"]
    assert c.periods[0].revenue == pytest.approx(12.5e9)
    assert [h[2] for h in c.headlines] == [
        "Sample Beverage raises its outlook",
        "Sample Beverage wins shelf space",
    ]  # six months back, not last winter
    assert c.filings == [(date(2026, 10, 28), "8-K — Earnings release (Item 2.02)")]
    # The same SEC industry first, then the closest movers, then the opposites.
    assert [(p.company.ticker, p.why[:17]) for p in sbc.peers] == [
        ("RIV", "same SEC industry"),
        ("ALK", "moves most like i"),
    ]
    assert sbc.peers[0].rho == pytest.approx(0.71)
    assert sbc.peers[0].company.headlines[0][2] == "Rival Drinks loses a contract"
    assert [o.ticker for o in sbc.opposites] == ["OPP"]
    assert w.tickers() == ["SBC", "BIG", "RIV", "ALK", "OPP"]

    text = facts.render(w)
    assert "- 3 months: +5.0%" in text
    assert "# Stock 1 to analyse\nSample Beverage Co (NYSE: SBC), link /stock/SBC" in text
    assert "- 3 months: +30.0% / +2.0% / +5.0%" in text
    assert "- TTM ended 2026-09-30: revenue $12.5 billion, net income $2.1 billion" in text
    assert "- Operating margin: 22.0% / 20.0% / 12.0%; percentile 90" in text
    assert "- Return on equity: n/a / 40.0% / n/a" in text
    assert "Typical move on earnings days, market taken out: 3.4% (over 8 reports)" in text
    assert "Rival Drinks (Nasdaq: RIV), link /stock/RIV" in text
    assert "## Peer of SBC (same SEC industry, correlation of daily returns 0.71)" in text
    assert "Opposite Mining (Nasdaq: OPP, link /stock/OPP), Materials, correlation -0.31" in text
    assert "A headline from last winter" not in text
    # Nothing about when a stock was featured.
    assert "2026-12-09" not in text and "pick" not in text.lower()


def test_choose_prefers_the_biggest_story_and_spreads_sectors() -> None:
    def co(t: str, sector: str, gap: float) -> facts.Company:
        c = facts.Company(0, t, t, sector, None)
        c.moves = [facts.Move("3 months", gap, None, 0.0), facts.Move("6 months", None, None, 0.0)]
        return c

    picks = [
        co("A", "Tech", 0.1),
        co("B", "Tech", 0.3),
        co("C", "Energy", -0.2),
        co("D", "Tech", 0.05),
    ]
    assert [c.ticker for c in facts.choose(picks)] == ["B", "C", "A"]
    assert [c.ticker for c in facts.choose(picks[:1])] == ["A"]


def test_clean_body_keeps_only_the_site_subset() -> None:
    body = (
        "# Big title\nIntro with [Sample](/stock/SBC) and [elsewhere](https://evil.example)"
        " and [Unknown](/stock/ZZZ).\n\n\n\n### Small\n<script>x</script>Text"
    )
    out = service.clean_body(body, {"SBC"})
    assert out == (
        "## Big title\nIntro with [Sample](/stock/SBC) and elsewhere and Unknown.\n\n"
        "## Small\nxText"
    )


def test_slugify() -> None:
    assert service.slugify("Banks lead; miners slip — Week 50!") == "banks-lead-miners-slip-week-50"
    assert service.slugify("???") == "week"


BODY = "Opening paragraph about [Sample Beverage](/stock/SBC). " * 10 + "\n\n## Picks\nMore."


class FakeAsker:
    def __init__(self, fail: bool = False) -> None:
        self.prompts: list[str] = []
        self.fail = fail

    def ask(
        self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int = 16000
    ) -> JsonReply:
        assert system == service.SYSTEM and schema == service.SCHEMA
        self.prompts.append(prompt)
        if self.fail:
            raise RuntimeError("declined (category None)")
        data = {
            "title": "Staples lead a quiet week",
            "summary": "  A look back. ",
            "body": BODY,
            "tickers": ["sbc", "BIG", "NOPE"],
        }
        return JsonReply(data, "claude-x", 3000, 900)


class FakeResearcher:
    def __init__(self, fail: bool = False) -> None:
        self.prompts: list[str] = []
        self.fail = fail

    def research(self, system: str, prompt: str, max_tokens: int = 16000) -> ResearchReply:
        assert system == service.RESEARCH_SYSTEM
        self.prompts.append(prompt)
        if self.fail:
            raise RuntimeError("search failed")
        return ResearchReply(
            "SBC: soft-drink demand held up as rates fell (Reuters, November).",
            [("Drinks makers gain", "https://news.example.com/r1")],
            4,
            "claude-x",
            20000,
            1500,
        )


def test_run_writes_one_draft_a_week(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    asker, researcher = FakeAsker(), FakeResearcher()
    r = service.run(conn, asker, SUNDAY, researcher=researcher)
    assert (r.status, r.slug, r.detail) == ("written", "staples-lead-a-quiet-week-2026-12-11", "")
    row = conn.execute(
        "SELECT status, title, summary, tickers, week_start, week_end, model, facts->'focus',"
        " facts->'sources', input_tokens FROM blog_posts"
    ).fetchone()
    assert row == (
        "draft",
        "Staples lead a quiet week",
        "A look back.",
        ["SBC", "BIG"],
        date(2026, 12, 7),
        FRIDAY,
        "claude-x",
        ["SBC", "BIG"],
        [{"title": "Drinks makers gain", "url": "https://news.example.com/r1"}],
        23000,
    )
    # The research sees the facts; the writer sees the facts and the notes.
    assert "# Stock 1 to analyse" in researcher.prompts[0]
    assert "<notes>\nSBC: soft-drink demand held up" in asker.prompts[0]

    assert service.run(conn, asker, SUNDAY).status == "exists"
    assert len(asker.prompts) == 1
    assert service.run(conn, asker, SUNDAY, force=True).status == "written"
    assert conn.execute("SELECT count(*) FROM blog_posts").fetchone() == (1,)

    conn.execute("UPDATE blog_posts SET status = 'published', published_at = now()")
    assert service.run(conn, asker, SUNDAY, force=True).status == "published"


def test_slow_claude_requests_do_not_lose_the_draft(
    conn: psycopg.Connection[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Research and writing take minutes; the database must not drop the idle connection."""
    seed(conn)
    keep = db.keep_awake
    monkeypatch.setattr(db, "keep_awake", lambda c: keep(c, every=0.05))

    class SlowAsker(FakeAsker):
        def ask(
            self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int = 16000
        ) -> JsonReply:
            time.sleep(0.9)
            return super().ask(system, prompt, schema)

    class SlowResearcher(FakeResearcher):
        def research(self, system: str, prompt: str, max_tokens: int = 16000) -> ResearchReply:
            time.sleep(0.9)
            return super().research(system, prompt)

    conn.execute("SET idle_session_timeout = '300ms'")
    r = service.run(conn, SlowAsker(), SUNDAY, researcher=SlowResearcher())
    conn.execute("SET idle_session_timeout = 0")
    assert r.status == "written"
    assert conn.execute("SELECT count(*) FROM blog_posts").fetchone() == (1,)


def test_a_failed_search_still_writes_from_the_data(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    asker = FakeAsker()
    r = service.run(conn, asker, SUNDAY, researcher=FakeResearcher(fail=True))
    assert (r.status, r.detail) == ("written", "written without research notes")
    assert "None: write from the facts alone." in asker.prompts[0]
    assert conn.execute("SELECT facts->>'research_failed' FROM blog_posts").fetchone() == (
        "search failed",
    )


def test_a_failed_reply_stores_nothing(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    r = service.run(conn, FakeAsker(fail=True), SUNDAY)
    assert r.status == "failed" and "declined" in r.detail
    assert conn.execute("SELECT count(*) FROM blog_posts").fetchone() == (0,)


def test_nothing_to_write_without_prices(conn: psycopg.Connection[Any]) -> None:
    assert service.run(conn, FakeAsker(), SUNDAY).status == "nothing"


def test_claude_research_resumes_a_paused_search_and_collects_sources() -> None:
    """The web-search loop, with a fake API client: a paused turn goes back unchanged with
    its container, the notes are the text of every turn, the sources the pages found."""
    from types import SimpleNamespace as NS

    from jobs.summary.service import ClaudeResearch

    usage = NS(input_tokens=100, output_tokens=10)
    page = NS(type="web_search_result", url="https://news.example.com/a", title="Rates fall")
    replies = [
        NS(
            stop_reason="pause_turn",
            model="m",
            usage=usage,
            container=NS(id="ctr_1"),
            content=[
                NS(type="text", text="Notes: "),
                NS(type="server_tool_use"),
                NS(type="web_search_tool_result", content=[page]),
            ],
        ),
        NS(
            stop_reason="end_turn",
            model="m",
            usage=usage,
            container=None,
            content=[NS(type="server_tool_use"), NS(type="text", text="rates fell.")],
        ),
    ]
    calls: list[dict[str, Any]] = []

    def create(**kw: Any) -> Any:
        calls.append({**kw, "messages": list(kw["messages"])})
        return replies[len(calls) - 1]

    r = ClaudeResearch.__new__(ClaudeResearch)
    r.model, r.max_searches = "m", 5
    r.client = NS(beta=NS(messages=NS(create=create)))
    out = r.research("sys", "facts")
    assert (out.text, out.searches, out.input_tokens) == ("Notes: rates fell.", 2, 200)
    assert out.sources == [("Rates fall", "https://news.example.com/a")]
    assert "container" not in calls[0] and calls[1]["container"] == "ctr_1"
    assert calls[1]["messages"][1] == {"role": "assistant", "content": replies[0].content}
    assert calls[0]["tools"][0]["type"] == "web_search_20260318"
