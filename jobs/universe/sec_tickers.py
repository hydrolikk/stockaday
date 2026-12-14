"""Map our tickers to SEC CIK numbers via company_tickers_exchange.json."""

from __future__ import annotations

from typing import Any

SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers_exchange.json"


def to_sec_ticker(ticker: str) -> str:
    """Our format uses dots for share classes (BRK.B); SEC uses dashes (BRK-B)."""
    return ticker.replace(".", "-").upper()


def parse_cik_map(payload: Any) -> dict[str, int]:
    """Returns SEC ticker -> CIK.

    Payload shape: {"fields": [...], "data": [[cik, name, ticker, exchange], ...]}.
    """
    fields = payload["fields"]
    i_cik, i_ticker = fields.index("cik"), fields.index("ticker")
    out: dict[str, int] = {}
    for row in payload["data"]:
        ticker = row[i_ticker]
        if ticker:
            out.setdefault(str(ticker).upper(), int(row[i_cik]))
    return out


def lookup_cik(ticker: str, cik_map: dict[str, int]) -> int | None:
    return cik_map.get(to_sec_ticker(ticker))
