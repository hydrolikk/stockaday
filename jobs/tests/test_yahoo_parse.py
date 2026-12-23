"""Parsing of real yfinance output (recorded fixture), without touching the network."""

from datetime import date
from pathlib import Path

import pandas as pd
import pytest

from jobs.providers.yahoo import bars_from_intraday, frames_from_download, to_yahoo_symbol

FIXTURE = Path(__file__).parent / "fixtures" / "yahoo_download_nvda_ko_2024-06.csv"


@pytest.fixture(scope="module")
def raw() -> pd.DataFrame:
    return pd.read_csv(FIXTURE, header=[0, 1], index_col=0, parse_dates=True)


def test_symbol_format() -> None:
    assert to_yahoo_symbol("BRK.B") == "BRK-B"
    assert to_yahoo_symbol("KO") == "KO"
    assert to_yahoo_symbol("^GSPC") == "^GSPC"


def test_bars_actions_and_errors(raw: pd.DataFrame) -> None:
    batch = frames_from_download(raw, {"NVDA": "NVDA", "KO": "KO", "ZZZZNOTREAL": "ZZZZ"})
    assert batch.errors == {"ZZZZ": "no data returned"}
    ko = batch.bars[batch.bars["symbol"] == "KO"]
    closes = dict(zip(ko["session_date"], ko["close"], strict=True))
    assert min(closes) == date(2024, 6, 5) and len(closes) == 9
    assert closes[date(2024, 6, 5)] == pytest.approx(63.92, abs=1e-4)
    assert ko["volume"].dtype == "int64"
    acts = {(r.symbol, r.ex_date, r.action): r.value for r in batch.actions.itertuples()}
    assert acts[("NVDA", date(2024, 6, 10), "split")] == 10.0
    assert acts[("KO", date(2024, 6, 14), "dividend")] == pytest.approx(0.485)
    assert acts[("NVDA", date(2024, 6, 11), "dividend")] == pytest.approx(0.01)  # post-split
    assert len(acts) == 3


def test_our_ticker_names_are_kept(raw: pd.DataFrame) -> None:
    batch = frames_from_download(raw, {"KO": "KO.X"})
    assert set(batch.bars["symbol"]) == {"KO.X"}


def test_missing_symbol_and_empty_frame() -> None:
    batch = frames_from_download(pd.DataFrame(), {"KO": "KO"})
    assert batch.errors == {"KO": "no data returned"} and batch.bars.empty


def test_a_day_without_prices_keeps_its_split_and_gives_no_bar(raw: pd.DataFrame) -> None:
    """Yahoo can send a session's row with empty prices for a day or more."""
    late = raw.copy()
    late.loc["2024-06-10", [("NVDA", c) for c in ("Open", "High", "Low", "Close", "Volume")]] = None
    batch = frames_from_download(late, {"NVDA": "NVDA"})
    assert date(2024, 6, 10) not in set(batch.bars["session_date"])
    split = batch.actions[batch.actions["action"] == "split"]
    assert list(split["ex_date"]) == [date(2024, 6, 10)] and list(split["value"]) == [10.0]


# Two made-up sessions: hourly prices without the closing auction.
HOURLY = pd.DataFrame(
    {
        "Open": [50.0, 51.0, 52.0, 53.0],
        "High": [51.5, 52.0, 53.5, 54.0],
        "Low": [49.5, 50.5, 51.0, 52.5],
        "Close": [51.0, 51.9, 53.0, 53.8],
        "Volume": [100.0, 200.0, 300.0, float("nan")],
    },
    index=pd.DatetimeIndex(
        ["2026-12-21 09:30", "2026-12-21 15:30", "2026-12-22 09:30", "2026-12-22 15:30"],
        tz="America/New_York",
    ),
)
MON, TUE = date(2026, 12, 21), date(2026, 12, 22)


def quote(when: str, **kw: float) -> dict[str, object]:
    return {"regularMarketTime": pd.Timestamp(when, tz="America/New_York"), **kw}


def test_bars_from_intraday_at_night_take_the_sessions_official_figures() -> None:
    meta = quote(
        "2026-12-22 16:00",
        regularMarketPrice=53.95,
        regularMarketDayHigh=54.1,
        regularMarketDayLow=50.9,
        regularMarketVolume=900,
        previousClose=52.0,
    )
    mon, tue = bars_from_intraday("KO", HOURLY, meta, [MON, TUE])
    assert tue == {
        "symbol": "KO", "session_date": TUE, "open": 52.0, "high": 54.1, "low": 50.9,
        "close": 53.95, "volume": 900,
    }  # fmt: skip
    # The day before: its official close, the rest from the hours; the high holds the close.
    assert (mon["open"], mon["high"], mon["low"], mon["close"], mon["volume"]) == (
        50.0, 52.0, 49.5, 52.0, 300,
    )  # fmt: skip


def test_bars_from_intraday_during_the_next_session() -> None:
    """The figures of the day are now Wednesday's: only Tuesday's close is official."""
    meta = quote("2026-12-23 10:00", regularMarketPrice=60.0, previousClose=54.05)
    meta["regularMarketTime"] = int(
        pd.Timestamp("2026-12-23 10:00", tz="America/New_York").timestamp()
    )
    mon, tue = bars_from_intraday("KO", HOURLY, meta, [MON, TUE])
    assert (tue["high"], tue["close"], tue["volume"]) == (54.05, 54.05, 300)
    assert mon["close"] == 51.9  # two sessions back: the last hour's price


def test_bars_from_intraday_without_prices_or_details() -> None:
    assert bars_from_intraday("KO", HOURLY.iloc[:0], {}, [TUE]) == []
    assert bars_from_intraday("KO", HOURLY, {}, [date(2026, 12, 18)]) == []
    assert bars_from_intraday("KO", HOURLY, {}, [TUE])[0]["close"] == 53.8
