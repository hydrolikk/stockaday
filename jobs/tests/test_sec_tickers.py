import json
from pathlib import Path

from jobs.universe.sec_tickers import lookup_cik, parse_cik_map, to_sec_ticker

FIXTURE = Path(__file__).parent / "fixtures" / "company_tickers_exchange_sample.json"


def test_ticker_format() -> None:
    assert to_sec_ticker("BRK.B") == "BRK-B"
    assert to_sec_ticker("ko") == "KO"


def test_cik_map_and_lookup() -> None:
    m = parse_cik_map(json.loads(FIXTURE.read_text()))
    assert lookup_cik("KO", m) == 21344
    assert lookup_cik("BRK.A", m) == lookup_cik("BRK.B", m) == 1067983
    assert lookup_cik("ZZZZ", m) is None
    assert None not in m and "" not in m  # rows without a ticker are skipped
