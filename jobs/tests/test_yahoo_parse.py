"""Parsing of real yfinance output (recorded fixture), without touching the network."""

from datetime import date
from pathlib import Path

import pandas as pd
import pytest

from jobs.providers.yahoo import frames_from_download, to_yahoo_symbol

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
