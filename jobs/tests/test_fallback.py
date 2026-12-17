"""Market cap and P/E from Yahoo when SEC data can't give them (SPEC §6.2)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import psycopg
import pytest

from jobs.providers import ProviderFundamentals
from jobs.providers.yahoo import fundamentals_from_info
from jobs.sec.service import SecConfig
from jobs.sec.service import run as run_sec
from jobs.stats.fallback import USE_FOR_DAYS, ProviderRow, apply
from jobs.stats.service import run as run_stats
from jobs.tests.test_sec_service import NOW, TODAY, fake, universe
from jobs.tests.test_stats import LAST, seed_prices, stats

INFO = json.loads((Path(__file__).parent / "fixtures/yahoo/info.json").read_text())


# --- reading Yahoo's info ----------------------------------------------------------------


def test_us_company_eps_is_price_over_pe() -> None:
    v = fundamentals_from_info(INFO["V"])
    assert (v.sector, v.industry) == ("Financial Services", "Credit Services")
    assert v.market_cap == INFO["V"]["marketCap"] and v.price == INFO["V"]["regularMarketPrice"]
    assert v.eps_ttm == pytest.approx(INFO["V"]["trailingEps"], rel=0.01)


def test_adr_reporting_in_another_currency_keeps_usd_per_adr() -> None:
    tsm = fundamentals_from_info(INFO["TSM"])  # financialCurrency TWD
    assert tsm.eps_ttm == pytest.approx(347.89 / 22.546339)
    nvo = fundamentals_from_info(INFO["NVO"])  # DKK
    assert nvo.eps_ttm == pytest.approx(39.7305 / 10.032954)


def test_losses_use_trailing_eps_only_in_the_same_currency() -> None:
    assert fundamentals_from_info(INFO["RIVN"]).eps_ttm == -2.26
    foreign_loss = {**INFO["TSM"], "trailingPE": None, "trailingEps": -40.0}
    assert fundamentals_from_info(foreign_loss).eps_ttm is None


def test_non_usd_quote_gives_nothing() -> None:
    cad = fundamentals_from_info({**INFO["V"], "currency": "CAD"})
    assert (cad.price, cad.market_cap, cad.eps_ttm) == (None, None, None)
    assert cad.sector == "Financial Services"  # the classification doesn't depend on currency
    assert fundamentals_from_info({}).market_cap is None


# --- bringing it to the latest close -----------------------------------------------------

ROW = ProviderRow(date(2026, 12, 7), price=100.0, market_cap=1e9, eps_ttm=5.0)


def test_apply_scales_to_last_close() -> None:
    f = apply(ROW, last_close=110.0, latest_session=date(2026, 12, 11), splits=[])
    assert f is not None and f.status == "ok"
    assert f.shares == pytest.approx(1e7) and f.market_cap == pytest.approx(1.1e9)
    assert f.pe_ttm == pytest.approx(22.0) and f.shares_as_of == date(2026, 12, 7)


def test_apply_split_since_fetch() -> None:
    f = apply(
        ROW, last_close=55.0, latest_session=date(2026, 12, 11), splits=[(date(2026, 12, 9), 2.0)]
    )
    assert f is not None
    assert f.shares == pytest.approx(2e7) and f.market_cap == pytest.approx(1.1e9)
    assert f.eps_ttm == pytest.approx(2.5) and f.pe_ttm == pytest.approx(22.0)


def test_apply_losses_and_missing_eps() -> None:
    loss = apply(
        ProviderRow(ROW.fetched_on, 100.0, 1e9, -1.0),
        last_close=100.0,
        latest_session=date(2026, 12, 11),
        splits=[],
    )
    assert loss is not None and loss.status == "negative_eps" and loss.pe_ttm is None
    none = apply(
        ProviderRow(ROW.fetched_on, 100.0, 1e9, None),
        last_close=100.0,
        latest_session=date(2026, 12, 11),
        splits=[],
    )
    assert none is not None and none.status == "missing" and none.market_cap == pytest.approx(1e9)


def test_apply_ignores_old_or_empty_rows() -> None:
    late = ROW.fetched_on + timedelta(days=USE_FOR_DAYS + 1)
    assert apply(ROW, last_close=1.0, latest_session=late, splits=[]) is None
    assert apply(None, last_close=1.0, latest_session=LAST, splits=[]) is None
    empty = ProviderRow(ROW.fetched_on, None, 1e9, 1.0)
    assert apply(empty, last_close=1.0, latest_session=LAST, splits=[]) is None


# --- the stats job with a fake provider --------------------------------------------------


class FakeProvider:
    name = "yahoo"

    def __init__(self, answers: dict[str, ProviderFundamentals | Exception]) -> None:
        self.answers = answers
        self.calls: list[str] = []

    def fetch(self, symbol: str) -> ProviderFundamentals:
        self.calls.append(symbol)
        a = self.answers.get(symbol, ProviderFundamentals(None, None, None))
        if isinstance(a, Exception):
            raise a
        return a


FETCH_AT = datetime(2026, 12, 11, 23, 0, tzinfo=UTC)


def setup(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    run_sec(conn, fake().client(), SecConfig(), TODAY, now=NOW)
    for t in ("KO", "BRK.A", "BRK.B", "TSM", "NOCIK"):
        seed_prices(conn, t)


def test_stats_falls_back_to_the_provider(conn: psycopg.Connection[Any]) -> None:
    setup(conn)
    p = FakeProvider(
        {
            "BRK.B": ProviderFundamentals(
                price=140.0,
                market_cap=1.4e12,
                eps_ttm=14.0,
                sector="Financial Services",
                industry="Insurance - Diversified",
            ),
            "TSM": ProviderFundamentals(price=35.0, market_cap=7e11, eps_ttm=-1.0),
            "NOCIK": RuntimeError("HTTP 404"),
        }
    )
    result = run_stats(conn, p, now=FETCH_AT)
    # Every stock with prices, for its sector; the ones needing the fallback first.
    assert p.calls[-1] == "KO" and sorted(p.calls) == ["BRK.A", "BRK.B", "KO", "NOCIK", "TSM"]
    assert (result.fetched, result.fetch_errors, result.from_provider) == (5, 1, 2)

    brk = stats(conn, "BRK.B")  # last close 70: half the price at fetch
    assert brk["fundamentals_source"] == "yahoo" and brk["fundamentals_status"] == "ok"
    assert brk["shares_outstanding"] == 10_000_000_000
    assert brk["market_cap"] == pytest.approx(7e11) and brk["pe_ttm"] == pytest.approx(5.0)
    assert brk["shares_as_of"] == date(2026, 12, 11) and brk["eps_basis"] is None
    tsm = stats(conn, "TSM")
    assert tsm["fundamentals_status"] == "negative_eps" and tsm["pe_ttm"] is None
    assert tsm["market_cap"] == pytest.approx(1.4e12)
    for t in ("BRK.A", "NOCIK"):  # no answer: as before
        s = stats(conn, t)
        assert s["fundamentals_source"] == "sec" and s["market_cap"] is None
    assert stats(conn, "KO")["fundamentals_source"] == "sec"
    errors = dict(
        conn.execute(
            "SELECT s.ticker, p.error FROM provider_fundamentals p JOIN securities s"
            " USING (security_id)"
        ).fetchall()
    )
    assert errors["NOCIK"] == "RuntimeError: HTTP 404" and errors["BRK.B"] is None
    assert errors["BRK.A"] == "no USD market cap"
    row = conn.execute(
        "SELECT p.sector, p.industry FROM provider_fundamentals p JOIN securities s"
        " USING (security_id) WHERE ticker = 'BRK.B'"
    ).fetchone()
    assert row == ("Financial Services", "Insurance - Diversified")

    # A day later: nothing is due again, the stored answers are still used.
    p2 = FakeProvider({})
    run_stats(conn, p2, now=FETCH_AT + timedelta(days=1))
    assert p2.calls == []
    # A failed fetch drops the figures, which would age unseen, but keeps the sector.
    p3 = FakeProvider({"BRK.B": RuntimeError("429")})
    run_stats(conn, p3, now=FETCH_AT + timedelta(days=8))
    assert "KO" not in p3.calls  # 30 days for a stock with SEC figures
    row = conn.execute(
        "SELECT p.market_cap, p.sector FROM provider_fundamentals p JOIN securities s"
        " USING (security_id) WHERE ticker = 'BRK.B'"
    ).fetchone()
    assert row == (None, "Financial Services")
    assert stats(conn, "BRK.B")["fundamentals_source"] == "sec"
    p4 = FakeProvider({"BRK.B": ProviderFundamentals(140.0, 1.4e12, 14.0)})
    run_stats(conn, p4, now=FETCH_AT + timedelta(days=16))
    assert stats(conn, "BRK.B")["market_cap"] == pytest.approx(7e11)
    # Without a provider (--no-fetch) too.
    run_stats(conn)
    assert stats(conn, "BRK.B")["fundamentals_source"] == "yahoo"


def test_refresh_order_and_limits(conn: psycopg.Connection[Any]) -> None:
    from jobs.stats.service import StatsResult, refresh_provider

    setup(conn)
    ids = dict(conn.execute("SELECT ticker, security_id FROM securities").fetchall())
    tickers = {ids[t]: t for t in ("KO", "BRK.A", "BRK.B", "TSM")}
    needs = {ids[t] for t in ("BRK.A", "BRK.B", "TSM")}
    p = FakeProvider({})
    refresh_provider(conn, p, tickers, needs, StatsResult(), FETCH_AT, max_fetches=2)
    assert p.calls == ["BRK.A", "BRK.B"]  # fallback stocks first
    # Never-fetched ones go first next time.
    p = FakeProvider({})
    refresh_provider(
        conn, p, tickers, needs, StatsResult(), FETCH_AT + timedelta(days=1), max_fetches=2
    )
    assert p.calls == ["TSM", "KO"]
    # After 9 days the fallback stocks are due again; KO only after 30.
    p = FakeProvider({})
    refresh_provider(conn, p, tickers, needs, StatsResult(), FETCH_AT + timedelta(days=9))
    assert sorted(p.calls) == ["BRK.A", "BRK.B", "TSM"]
    p = FakeProvider({})
    refresh_provider(conn, p, tickers, needs, StatsResult(), FETCH_AT + timedelta(days=32))
    assert "KO" in p.calls
    # The provider failing every time: stop after 10 in a row.
    many = {i: f"T{i}" for i in range(20)}
    conn.execute("SET session_replication_role = replica")  # ids need no securities rows here
    p = FakeProvider({f"T{i}": RuntimeError("429") for i in range(20)})
    res = StatsResult()
    refresh_provider(conn, p, many, set(), res, FETCH_AT)
    assert len(p.calls) == 10 and res.fetch_errors == 10
