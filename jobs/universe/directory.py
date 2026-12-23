"""Download and parse Nasdaq Trader's two symbol files (SPEC §2.1): otherlisted.txt, which holds
the NYSE's stocks, and nasdaqlisted.txt, which holds Nasdaq's own."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import httpx

from jobs.net import get_with_retry

OTHERLISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
NASDAQLISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
EXPECTED_HEADER = [
    "ACT Symbol",
    "Security Name",
    "Exchange",
    "CQS Symbol",
    "ETF",
    "Round Lot Size",
    "Test Issue",
    "NASDAQ Symbol",
]
NASDAQ_HEADER = [
    "Symbol",
    "Security Name",
    "Market Category",
    "Test Issue",
    "Financial Status",
    "Round Lot Size",
    "ETF",
    "NextShares",
]
NYSE = "N"
NASDAQ = "Q"
EXCHANGES = {NYSE: "NYSE", NASDAQ: "Nasdaq"}  # the ones we follow, as the site names them
# Nasdaq's market tiers, from the strictest listing rules to the loosest: Global Select, Global,
# Capital Market. New listings come in this order when a run takes only some of them.
NASDAQ_TIERS = "QGS"
MIN_ROWS = 1000  # real files have ~7,700 and ~5,600 rows; fewer means a truncated download


class DirectoryFormatError(ValueError):
    pass


@dataclass(frozen=True)
class DirectoryRow:
    act_symbol: str
    security_name: str
    exchange: str
    cqs_symbol: str
    etf: bool
    test_issue: bool
    tier: str = ""  # Nasdaq's market category; empty for other exchanges

    @property
    def rank(self) -> int:
        """Which new listings come first: the NYSE's, then Nasdaq's by tier."""
        if self.exchange != NASDAQ:
            return 0
        return (NASDAQ_TIERS + self.tier).index(self.tier) + 1


@dataclass(frozen=True)
class Directory:
    rows: list[DirectoryRow]
    created_at: datetime | None

    def nyse(self) -> list[DirectoryRow]:
        return [r for r in self.rows if r.exchange == NYSE]


def _flag(value: str, field: str, line_no: int) -> bool:
    if value == "Y":
        return True
    if value == "N":
        return False
    raise DirectoryFormatError(f"line {line_no}: {field} must be Y or N, got {value!r}")


def _lines(text: str, header: list[str]) -> tuple[list[tuple[int, list[str]]], datetime | None]:
    """The data lines of a symbol file, split into fields, and when the file was made."""
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines or lines[0].split("|") != header:
        raise DirectoryFormatError("unexpected header line; the file format may have changed")
    created_at: datetime | None = None
    out: list[tuple[int, list[str]]] = []
    for line_no, line in enumerate(lines[1:], start=2):
        if line.startswith("File Creation Time:"):
            stamp = line.split(":", 1)[1].split("|")[0].strip()  # e.g. 1214202612:11
            try:
                created_at = datetime.strptime(stamp, "%m%d%Y%H:%M")
            except ValueError:
                created_at = None
            continue
        parts = [p.strip() for p in line.split("|")]
        if len(parts) != len(header):
            raise DirectoryFormatError(
                f"line {line_no}: expected {len(header)} fields, got {len(parts)}"
            )
        out.append((line_no, parts))
    return out, created_at


def _directory(rows: list[DirectoryRow], created_at: datetime | None, min_rows: int) -> Directory:
    if len(rows) < min_rows:
        raise DirectoryFormatError(f"only {len(rows)} rows; expected at least {min_rows}")
    return Directory(rows=rows, created_at=created_at)


def parse(text: str, min_rows: int = MIN_ROWS) -> Directory:
    """otherlisted.txt: every exchange but Nasdaq."""
    lines, created_at = _lines(text, EXPECTED_HEADER)
    rows = [
        DirectoryRow(
            act_symbol=p[0],
            security_name=" ".join(p[1].split()),
            exchange=p[2],
            cqs_symbol=p[3],
            etf=_flag(p[4], "ETF", n),
            test_issue=_flag(p[6], "Test Issue", n),
        )
        for n, p in lines
    ]
    return _directory(rows, created_at, min_rows)


def parse_nasdaq(text: str, min_rows: int = MIN_ROWS) -> Directory:
    """nasdaqlisted.txt. NextShares (exchange-traded managed funds) count as ETFs."""
    lines, created_at = _lines(text, NASDAQ_HEADER)
    rows = [
        DirectoryRow(
            act_symbol=p[0],
            security_name=" ".join(p[1].split()),
            exchange=NASDAQ,
            cqs_symbol=p[0],
            etf=_flag(p[6], "ETF", n) or _flag(p[7], "NextShares", n),
            test_issue=_flag(p[3], "Test Issue", n),
            tier=p[2],
        )
        for n, p in lines
    ]
    return _directory(rows, created_at, min_rows)


def download(client: httpx.Client, url: str = OTHERLISTED_URL) -> str:
    return get_with_retry(client, url).text
