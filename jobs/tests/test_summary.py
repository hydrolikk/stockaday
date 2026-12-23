"""The company summary job (SPEC §6.5): the 10-K business section, the facts block, and the run.
No network: the writer and the SEC client are fakes."""

from __future__ import annotations

import json
from datetime import date, timedelta
from types import SimpleNamespace
from typing import Any

import psycopg
import pytest

from jobs.summary import inputs, service, tenk
from jobs.tests.conftest import FIXTURES

TODAY = date(2026, 12, 16)
LAST = date(2026, 12, 15)  # last session
TENK_URL = "https://www.sec.gov/Archives/edgar/data/21344/0001/sample-20251231.htm"


def sample_html() -> str:
    return (FIXTURES / "sec" / "tenk_sample.htm").read_text()


# --- the 10-K's business section ------------------------------------------------------------


def test_html_text_drops_hidden_xbrl_and_keeps_one_line_per_block() -> None:
    text = tenk.html_text(sample_html())
    assert "hidden XBRL" not in text
    assert "ITEM 1. BUSINESS" in text.splitlines()  # &#160; became spaces, then collapsed
    assert "Sample Beverage Co. makes and sells soft drinks" in text


def test_business_section_skips_the_table_of_contents() -> None:
    body = tenk.business_section(tenk.html_text(sample_html()))
    assert body is not None
    assert body.startswith("General\nSample Beverage Co. makes")
    assert body.endswith("6,000 worked in the United States.")
    assert "RISK FACTORS" not in body and "Properties" not in body


def test_business_section_is_cut_at_a_line_end() -> None:
    body = tenk.business_section(tenk.html_text(sample_html()), max_chars=400)
    assert body is not None and len(body) <= 400
    assert body.endswith(".")  # a whole line, not half a sentence


def test_a_20f_uses_item_4() -> None:
    text = "\n".join(
        [
            "Item 4. Information on the Company",
            "Item 5. Operating and Financial Review",
            "ITEM 4. INFORMATION ON THE COMPANY",
            "A. History",
            "We make tyres. " * 60,
            "ITEM 4A. UNRESOLVED STAFF COMMENTS",
            "None.",
        ]
    )
    body = tenk.business_section(text)
    assert body is not None and body.startswith("A. History\nWe make tyres.")


def test_no_section_found() -> None:
    assert tenk.business_section("Annual report\nWe make things.") is None


# --- the facts block --------------------------------------------------------------------------


def sessions(n: int) -> list[date]:
    out: list[date] = []
    d = LAST
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return out[::-1]


def seed(conn: psycopg.Connection[Any]) -> None:
    days = sessions(300)
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen)"
        " VALUES (1, 'SBC', 'Sample Beverage Co', 21344, 'Consumer Staples', '2020-01-01'),"
        " (2, 'NEW', 'Newly Listed Inc', NULL, 'Consumer Staples', '2026-12-01')"
    )
    conn.execute(
        "INSERT INTO sec_companies (cik, name, sic_description)"
        " VALUES (21344, 'SAMPLE BEVERAGE CO', 'Bottled & Canned Soft Drinks')"
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO benchmark_prices (symbol, session_date, close) VALUES ('^GSPC', %s, %s)",
            [(d, 5000.0 if i < len(days) - 1 else 5050.0) for i, d in enumerate(days)],
        )
        cur.executemany(
            "INSERT INTO sector_index (sector, session_date, level, n_constituents)"
            " VALUES ('Consumer Staples', %s, %s, 50)",
            [(d, 100.0 if i < len(days) - 1 else 102.0) for i, d in enumerate(days)],
        )
        cur.executemany(
            "INSERT INTO daily_prices (security_id, session_date, open, high, low, close, volume)"
            " VALUES (1, %s, 50, 50, 50, %s, 1000)",
            [(d, 50.0 if i < len(days) - 1 else 55.0) for i, d in enumerate(days)],
        )
        cur.executemany(
            "INSERT INTO daily_prices (security_id, session_date, open, high, low, close, volume)"
            " VALUES (2, %s, 10, 10, 10, 10, 1000)",
            [(d,) for d in days[-10:]],
        )
    conn.execute(
        "INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,"
        " headline_key, source, url, session_date) VALUES"
        " (1, 'finnhub', 'a', '2026-12-10 14:00Z', 'Sample Beverage raises its outlook',"
        "  'k1', 'Daily Ledger', 'https://news.example.com/1', '2026-12-10'),"
        " (1, 'finnhub', 'b', '2026-05-01 14:00Z', 'An old headline',"
        "  'k2', 'Daily Ledger', 'https://news.example.com/2', '2026-05-01')"
    )
    conn.execute(
        "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
        " report_date, items, is_earnings, title, url, session_date) VALUES"
        " ('0001', 21344, '10-K', false, '2026-02-20 21:00Z', '2025-12-31', NULL, false,"
        "  '10-K — Annual report', %s, '2026-02-23'),"
        " ('0002', 21344, '8-K', false, '2026-10-21 12:00Z', NULL, '{2.02}', true,"
        "  '8-K — Earnings release (Item 2.02)', 'https://www.sec.gov/x', '2026-10-21')",
        (TENK_URL,),
    )


def test_load_and_render(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    x = inputs.load(conn, 1)
    assert x is not None
    assert x.as_of_session == LAST and x.industry == "Bottled & Canned Soft Drinks"
    m1 = x.moves[0]
    assert m1.label == "1 month"
    assert m1.stock == pytest.approx(0.10) and m1.sector == pytest.approx(0.02)
    assert m1.market == pytest.approx(0.01)
    assert [h[3] for h in x.headlines] == ["Sample Beverage raises its outlook"]  # 90 days
    assert x.filings == [(date(2026, 10, 21), "8-K — Earnings release (Item 2.02)")]
    assert x.annual is not None and x.annual.url == TENK_URL

    x.business_text = "We sell drinks."
    text = inputs.render(x, TODAY)
    assert "Company: Sample Beverage Co (NYSE: SBC)" in text
    assert "- 1 month: +10.0% / +2.0% / +1.0%" in text
    assert "- 2026-12-10 (Daily Ledger): Sample Beverage raises its outlook" in text
    assert "latest 10-K for the period ended 2025-12-31" in text
    assert "<business_section>\nWe sell drinks.\n</business_section>" in text
    assert x.record()["headline_ids"] == [1]

    conn.execute("UPDATE securities SET exchange = 'Nasdaq' WHERE security_id = 1")
    x = inputs.load(conn, 1)
    assert x is not None
    x.market_cap = 34e6
    text = inputs.render(x, TODAY)
    assert "Company: Sample Beverage Co (Nasdaq: SBC)" in text
    assert "Market cap: $34 million" in text


def test_a_stock_listed_recently_has_no_older_moves(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    x = inputs.load(conn, 2)
    assert x is not None and x.moves[0].stock is None and x.moves[0].market is not None
    text = inputs.render(x, TODAY)
    assert "- 1 month: n/a / +2.0% / +1.0%" in text
    assert "- none" in text  # no filings, no headlines


def test_no_prices_no_inputs(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (3, 'ZZZ', 'Zed', '2026-12-01')"
    )
    assert inputs.load(conn, 3) is None


# --- the run ----------------------------------------------------------------------------------


class FakeWriter:
    def __init__(self, fail: bool = False) -> None:
        self.prompts: list[str] = []
        self.fail = fail

    def write(self, system: str, prompt: str) -> service.Written:
        assert system == service.SYSTEM
        self.prompts.append(prompt)
        if self.fail:
            raise service.SummaryRefused("declined (category None)")
        return service.Written(
            "It sells drinks.", "It rose 10% this month.", "claude-x", 900, 120, "Sells drinks."
        )


class FakeSec:
    def __init__(self, fail: bool = False) -> None:
        self.urls: list[str] = []
        self.fail = fail

    def get_text(self, url: str) -> str:
        self.urls.append(url)
        if self.fail:
            raise RuntimeError("HTTP 503")
        return sample_html()


def picks(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " (%s, 2, 'random'), (%s, 1, 'random')",
        (TODAY, TODAY + timedelta(days=1)),
    )


def test_writes_tomorrows_and_todays_pick_once(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    picks(conn)
    assert service.pick_targets(conn, TODAY) == [1, 2]  # tomorrow's first
    writer, sec = FakeWriter(), FakeSec()
    r = service.run(conn, writer, sec, TODAY, service.pick_targets(conn, TODAY))
    assert r.written == ["SBC", "NEW"] and r.no_business_section == ["NEW"]
    assert sec.urls == [TENK_URL]
    assert "Sample Beverage Co. makes and sells soft drinks" in writer.prompts[0]
    row = conn.execute(
        "SELECT written_on, as_of_session, business, recent, model, inputs, input_tokens, tagline"
        " FROM stock_summaries WHERE security_id = 1"
    ).fetchone()
    assert row is not None
    assert row[:5] == (TODAY, LAST, "It sells drinks.", "It rose 10% this month.", "claude-x")
    assert row[5]["annual_report"] == "0001" and row[6] == 900 and row[7] == "Sells drinks."
    assert r.stats()["input_tokens"] == 1800

    # The next run (the pick guard after midnight) reuses them: no second request.
    again = service.run(conn, writer, sec, TODAY + timedelta(days=1), [1, 2])
    assert again.written == [] and again.reused == ["SBC", "NEW"] and len(writer.prompts) == 2


def test_force_rewrites_the_same_day(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    service.run(conn, FakeWriter(), FakeSec(), TODAY, [1])
    r = service.run(conn, FakeWriter(), FakeSec(), TODAY, [1, 1], force=True)
    assert r.written == ["SBC"]
    assert conn.execute("SELECT count(*) FROM stock_summaries").fetchone() == (1,)


def test_a_failed_10k_download_still_writes(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    writer = FakeWriter()
    r = service.run(conn, writer, FakeSec(fail=True), TODAY, [1])
    assert r.written == ["SBC"] and r.no_business_section == ["SBC"]
    assert "<business_section>" not in writer.prompts[0]


def test_a_refusal_is_recorded_and_nothing_stored(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    r = service.run(conn, FakeWriter(fail=True), FakeSec(), TODAY, [1])
    assert r.failed == {"SBC": "declined (category None)"} and r.written == []
    assert conn.execute("SELECT count(*) FROM stock_summaries").fetchone() == (0,)


def test_unknown_ticker(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    assert service.ticker_targets(conn, ["SBC"]) == [1]
    with pytest.raises(SystemExit, match="ZZZ"):
        service.ticker_targets(conn, ["SBC", "ZZZ"])


# --- the Claude request -------------------------------------------------------------------------


def fake_response(stop: str, text: str = "") -> SimpleNamespace:
    return SimpleNamespace(
        stop_reason=stop,
        stop_details=SimpleNamespace(category="cyber") if stop == "refusal" else None,
        content=[SimpleNamespace(type="thinking"), SimpleNamespace(type="text", text=text)],
        model="claude-opus-5-5",
        usage=SimpleNamespace(input_tokens=2500, output_tokens=300),
    )


def claude_writer(resp: SimpleNamespace, calls: list[dict[str, Any]]) -> service.ClaudeWriter:
    claude = service.ClaudeJson.__new__(service.ClaudeJson)
    claude.model = service.MODEL

    def create(**kw: Any) -> SimpleNamespace:
        calls.append(kw)
        return resp

    claude.client = SimpleNamespace(  # type: ignore[assignment]
        beta=SimpleNamespace(messages=SimpleNamespace(create=create))
    )
    w = service.ClaudeWriter.__new__(service.ClaudeWriter)
    w.claude = claude
    return w


def test_claude_request_and_reply() -> None:
    calls: list[dict[str, Any]] = []
    points = [" It rose 10%, more than its sector. ", "", "Earnings beat.", "Deal.", "A fourth."]
    reply = json.dumps(
        {"tagline": " Sells \n drinks. ", "business": " It sells drinks. ", "recent": points}
    )
    out = claude_writer(fake_response("end_turn", reply), calls).write("sys", "facts")
    # Points one per line, blanks dropped, at most three kept.
    recent = "It rose 10%, more than its sector.\nEarnings beat.\nDeal."
    assert out == service.Written(
        "It sells drinks.", recent, "claude-opus-5-5", 2500, 300, "Sells drinks."
    )
    kw = calls[0]
    assert kw["model"] == "claude-opus-5-5" and kw["fallbacks"] == "default"
    assert kw["output_config"]["format"]["schema"] == service.SCHEMA
    assert kw["messages"] == [{"role": "user", "content": "facts"}]


def test_an_empty_field_is_an_error() -> None:
    reply = json.dumps({"business": "It sells drinks.", "recent": [" "]})
    with pytest.raises(RuntimeError, match="empty field"):
        claude_writer(fake_response("end_turn", reply), []).write("sys", "facts")


def test_claude_refusal_raises() -> None:
    with pytest.raises(service.SummaryRefused, match="cyber"):
        claude_writer(fake_response("refusal"), []).write("sys", "facts")


def test_a_tagline_too_long_for_its_place_is_left_out() -> None:
    for tagline in ("", "Sells " + "drinks and " * 20):
        reply = json.dumps({"tagline": tagline, "business": "It sells drinks.", "recent": ["Up."]})
        out = claude_writer(fake_response("end_turn", reply), []).write("sys", "facts")
        assert out.tagline is None and out.business == "It sells drinks."
