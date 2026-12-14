"""Download and parse otherlisted.txt."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import httpx

from jobs.net import get_with_retry

OTHERLISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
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
NYSE = "N"
MIN_ROWS = 1000  # a real file has ~7,700 rows; fewer means a truncated download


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


def parse(text: str, min_rows: int = MIN_ROWS) -> Directory:
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines or lines[0].split("|") != EXPECTED_HEADER:
        raise DirectoryFormatError("unexpected header line; the file format may have changed")
    created_at: datetime | None = None
    rows: list[DirectoryRow] = []
    for line_no, line in enumerate(lines[1:], start=2):
        if line.startswith("File Creation Time:"):
            stamp = line.split(":", 1)[1].split("|")[0].strip()  # e.g. 1214202612:11
            try:
                created_at = datetime.strptime(stamp, "%m%d%Y%H:%M")
            except ValueError:
                created_at = None
            continue
        parts = line.split("|")
        if len(parts) != len(EXPECTED_HEADER):
            raise DirectoryFormatError(f"line {line_no}: expected 8 fields, got {len(parts)}")
        rows.append(
            DirectoryRow(
                act_symbol=parts[0].strip(),
                security_name=" ".join(parts[1].split()),
                exchange=parts[2].strip(),
                cqs_symbol=parts[3].strip(),
                etf=_flag(parts[4].strip(), "ETF", line_no),
                test_issue=_flag(parts[6].strip(), "Test Issue", line_no),
            )
        )
    if len(rows) < min_rows:
        raise DirectoryFormatError(f"only {len(rows)} rows; expected at least {min_rows}")
    return Directory(rows=rows, created_at=created_at)


def download(client: httpx.Client) -> str:
    return get_with_retry(client, OTHERLISTED_URL).text
