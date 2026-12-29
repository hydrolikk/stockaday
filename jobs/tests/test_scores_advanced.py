"""Sortino, Calmar and the Fama-French factors (SPEC §2.8, §6.7). Every figure here is invented."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import pandas as pd
import psycopg
import pytest

from jobs.providers import FACTOR_COLUMNS
from jobs.providers.french import URL, FactorFileError, FrenchFactorProvider, parse_daily, unzip
from jobs.scores import advanced as ad
from jobs.scores import portfolio as pf
from jobs.scores.service import load_factors, refresh_factors

SAMPLE = (Path(__file__).parent / "fixtures/french_5_factors_daily_synthetic.csv").read_text()
DAYS = pd.bdate_range("2023-01-02", periods=900)
rng = np.random.default_rng(5)


def series(values: Any, days: pd.DatetimeIndex = DAYS) -> pd.Series:
    return pd.Series(np.asarray(values, dtype=float), index=days[-len(values) :])


def archive(text: str, name: str = "F-F_Research_Data_5_Factors_2x3_daily.csv") -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(name, text)
    return out.getvalue()


# --- Sortino ----------------------------------------------------------------------------------


def test_sortino_by_hand() -> None:
    # Two days in a row, over and over: +2% then −1%, with cash at 0.
    r = series([0.02, -0.01] * 378)
    out = ad.sortino(r, r, rf=0.0)
    ret = 0.005 * 252
    downside = np.sqrt(0.01**2 / 2 * 252)
    assert out["status"] == "ok" and out["obs"] == 756
    assert out["stock"]["ret"] == round(ret, 4)
    assert out["stock"]["downside"] == round(downside, 4)
    assert out["stock"]["sortino"] == round(ret / downside, 3)
    assert out["market"] == out["stock"]


def test_rises_do_not_lower_the_sortino_ratio() -> None:
    calm = np.tile([0.01, -0.01, 0.002], 252)
    leap = calm.copy()
    leap[::30] = 0.08  # the same falls, some much larger rises
    a, b = (ad.sortino(series(x), series(calm)) for x in (calm, leap))
    assert b["stock"]["downside"] == a["stock"]["downside"]
    assert b["stock"]["sortino"] > a["stock"]["sortino"]
    # The Sharpe ratio counts them: it improves by a smaller share of its denominator.
    assert b["stock"]["sharpe"] < b["stock"]["sortino"]


def test_the_sharpe_ratio_is_the_one_of_the_balance_card() -> None:
    r = series(rng.normal(0.0006, 0.015, 900))
    market = series(rng.normal(0.0004, 0.01, 900))
    x = r.reindex(DAYS[-756:]).to_numpy(float)
    expected = pf.stats(x[:, None], np.ones(1), ad.RISK_FREE)
    out = ad.sortino(r, market)["stock"]
    assert (out["ret"], out["sharpe"]) == (expected["ret"], expected["sharpe"])


def test_a_young_stock_has_no_ratio_and_the_index_covers_the_same_time() -> None:
    market = series([0.05] * 300 + list(rng.normal(0.0, 0.01, 600)))
    young = series(rng.normal(0.0, 0.02, 499))
    for model in (ad.sortino, ad.calmar):
        assert model(young, market) == {"status": "insufficient", "obs": 499}
    # Listed 550 sessions ago: the index's rise before that does not count.
    out = ad.sortino(series(rng.normal(0.0, 0.02, 550)), market)
    assert out["obs"] == 550 and out["market"]["ret"] < 1


# --- Calmar -----------------------------------------------------------------------------------


def test_calmar_by_hand() -> None:
    # Flat, then +100%, then −50% (back to the start), then +60%.
    r = np.zeros(756)
    r[100], r[200], r[300] = 1.0, -0.5, 0.6
    out = ad.calmar(series(r), series(r))["stock"]
    window = DAYS[-756:]
    assert out["drop"] == -0.5
    assert out["peak"] == window[100].date().isoformat()
    assert out["low"] == window[200].date().isoformat()
    assert out["back"] is None  # 1.6 against a high of 2
    years = (window[-1] - DAYS[-757]).days / 365.25
    # One year before the first return the series has no earlier price: it starts on that day.
    assert out["cagr"] == pytest.approx(1.6 ** (1 / years) - 1, abs=0.001)
    assert out["calmar"] == pytest.approx(out["cagr"] / 0.5, abs=0.001)


def test_calmar_gives_the_day_the_old_high_came_back() -> None:
    r = np.zeros(756)
    r[50], r[60], r[400] = 0.10, -0.20, 0.30
    out = ad.calmar(series(r), series(r))["stock"]
    assert out["back"] == DAYS[-756:][400].date().isoformat()


def test_calmar_is_negative_when_the_stock_lost_money_and_absent_without_a_drop() -> None:
    down = ad.calmar(series([-0.001] * 756), series([0.001] * 756))
    assert down["stock"]["calmar"] < 0 and down["market"] is None
    assert ad.calmar(series([0.001] * 756), series([0.001] * 756))["status"] == "insufficient"


# --- The five factors -------------------------------------------------------------------------


def fake_factors(n: int = 900) -> pd.DataFrame:
    frame = pd.DataFrame(
        rng.normal(0.0002, [0.010, 0.006, 0.007, 0.004, 0.004], (n, 5)),
        index=DAYS[-n:],
        columns=ad.FACTORS,
    )
    frame["cash"] = 0.0002
    return frame


def test_the_regression_finds_the_exposures_a_stock_was_built_with() -> None:
    f = fake_factors()
    built = {"market": 1.2, "size": 0.6, "value": -0.4, "profitability": 0.0, "investment": 0.3}
    r = f["cash"] + 0.0003 + sum(b * f[k] for k, b in built.items())
    r += rng.normal(0, 0.004, len(f))
    out = ad.fama_french(r, f)
    assert out["status"] == "ok" and out["obs"] == 756
    assert (out["start"], out["end"]) == (str(DAYS[-756].date()), str(DAYS[-1].date()))
    for name, b in built.items():
        estimate, se = out["exposures"][name]
        assert 0 < se < 0.1 and abs(estimate - b) < 4 * se
    assert 0.8 < out["r2"] < 1
    alpha, se = out["alpha"]
    assert abs(alpha - 0.0003 * 252) < 4 * se


def test_the_errors_match_plain_ones_on_noise_and_grow_with_autocorrelation() -> None:
    n = 756
    x = np.column_stack([np.ones(n), rng.normal(size=n)])
    e = rng.normal(size=n)
    plain = np.sqrt(np.diag(np.linalg.inv(x.T @ x)) * float(e @ e) / (n - 2))
    assert np.sqrt(np.diag(ad._newey_west(x, e, ad.LAGS))) == pytest.approx(plain, rel=0.25)
    slow = np.convolve(rng.normal(size=n + 4), np.ones(5), "valid")
    naive = float(np.sqrt(np.linalg.inv(x.T @ x)[0, 0] * float(slow @ slow) / (n - 2)))
    assert np.sqrt(ad._newey_west(x, slow, ad.LAGS)[0, 0]) > 1.4 * naive


def test_the_window_ends_with_the_factors_not_with_the_prices() -> None:
    f = fake_factors().iloc[:-60]  # published some weeks late
    r = series(rng.normal(0, 0.01, 900))
    out = ad.fama_french(r, f)
    assert out["end"] == str(DAYS[-61].date()) and out["obs"] == 756


def test_no_exposures_without_factors_or_history() -> None:
    r = series(rng.normal(0, 0.01, 900))
    assert ad.fama_french(r, fake_factors().iloc[:0]) == {"status": "missing"}
    assert ad.fama_french(r.iloc[-300:], fake_factors()) == {"status": "insufficient", "obs": 300}
    frozen = fake_factors()["cash"]  # earns exactly cash: nothing to explain
    f = fake_factors()
    assert ad.fama_french(frozen, f)["status"] == "insufficient"


# --- The library's file -----------------------------------------------------------------------


def test_parse_the_daily_file() -> None:
    frame = parse_daily(SAMPLE)
    assert list(frame.columns) == FACTOR_COLUMNS
    # The day with missing values is left out; percents become fractions.
    assert [str(d.date()) for d in frame.index] == ["2026-09-24", "2026-09-25", "2026-09-29"]
    assert frame.iloc[1].tolist() == pytest.approx([-0.0125, 0.0033, 0.0041, -0.0012, 0.002, 2e-4])


@pytest.mark.parametrize(
    ("old", "new", "reason"),
    [
        ("Mkt-RF,SMB", "SMB,Mkt-RF", "no header row"),  # columns in another order
        ("   -1.25", "  -125.0", "not daily returns"),
        ("    0.33", "     abc", "unreadable"),
        ("    0.41,", "", "5 values"),
        ("20260929", "20260901", "not in order"),
    ],
)
def test_a_file_in_another_shape_is_refused(old: str, new: str, reason: str) -> None:
    assert old in SAMPLE
    with pytest.raises(FactorFileError, match=reason):
        parse_daily(SAMPLE.replace(old, new, 1))


def test_an_archive_must_hold_one_csv() -> None:
    assert unzip(archive(SAMPLE)) == SAMPLE
    for content in (b"<html>moved</html>", archive(SAMPLE, "readme.txt")):
        with pytest.raises(FactorFileError):
            unzip(content)


def provider(handler: Any) -> FrenchFactorProvider:
    return FrenchFactorProvider(httpx.Client(transport=httpx.MockTransport(handler)), waits=())


def test_refresh_replaces_the_rows_and_keeps_them_when_the_download_fails(
    conn: psycopg.Connection[Any],
) -> None:
    asked: list[str] = []

    def ok(request: httpx.Request) -> httpx.Response:
        asked.append(str(request.url))
        return httpx.Response(200, content=archive(SAMPLE))

    assert load_factors(conn).empty
    assert refresh_factors(conn, provider(ok)) == "3 days"
    assert asked == [URL]
    stored = load_factors(conn)
    assert stored["market"].tolist() == pytest.approx([0.0051, -0.0125, 0.0008])

    # The library corrected a past day.
    revised = SAMPLE.replace("0.51", "0.55")
    refresh_factors(conn, provider(lambda _: httpx.Response(200, content=archive(revised))))
    assert load_factors(conn)["market"].iloc[0] == pytest.approx(0.0055)

    shorter = SAMPLE.replace("20260929,    0.08,    0.00,   -0.15,    0.31,    0.07,    0.02\n", "")
    for response in (
        httpx.Response(503),
        httpx.Response(404),
        httpx.Response(200, content=b"<html>under maintenance</html>"),
        httpx.Response(200, content=archive(shorter)),
    ):
        said = refresh_factors(conn, provider(lambda _, r=response: r))
        assert said.startswith("failed: ")
        assert len(load_factors(conn)) == 3
