"""The Fama-French five factors, daily. The ONLY module that talks to the Kenneth R. French Data
Library (SPEC §2.8).

One zipped CSV holds every day since 1963, in percent. The file starts with a few lines of notes and
ends with a copyright line. The library adds a month at a time, some five weeks late, and can revise
past days.

Its terms (data_library.html): others may use the data "as academics would, to produce summary
statistics, charts, and figures"; redistribution "in any form" is not allowed. So the factor returns
stay in the database, closed to the website, and no copy of the file enters this public repo.
"""

from __future__ import annotations

import io
import zipfile
from datetime import date, datetime

import httpx
import pandas as pd

from jobs.net import RETRY_WAITS, get_with_retry, public_client
from jobs.providers import FACTOR_COLUMNS

URL = (
    "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/"
    "F-F_Research_Data_5_Factors_2x3_daily_CSV.zip"
)
HEADER = ["Mkt-RF", "SMB", "HML", "RMW", "CMA", "RF"]  # the file's names for FACTOR_COLUMNS
MAX_BYTES = 20_000_000  # unzipped; the real file is 1 MB
MISSING = {-99.99, -999.0}  # what the library writes for a missing value
MAX_MOVE = 40.0  # percent in a day: anything beyond is not a factor return


class FactorFileError(ValueError):
    """The download is not the file we know."""


def parse_daily(text: str) -> pd.DataFrame:
    """The CSV -> FACTOR_COLUMNS as fractions, indexed by date, oldest first."""
    rows: list[list[float]] = []
    days: list[date] = []
    started = False
    for line in text.splitlines():
        cells = [c.strip() for c in line.split(",")]
        if not started:
            started = cells[0] == "" and cells[1:] == HEADER
            continue
        if len(cells[0]) != 8 or not cells[0].isdigit():
            if days:
                break  # the copyright line, or another table
            continue
        try:
            values = [float(c) for c in cells[1:]]
            day = datetime.strptime(cells[0], "%Y%m%d").date()
        except ValueError as exc:
            raise FactorFileError(f"unreadable line {line!r}") from exc
        if len(values) != len(HEADER):
            raise FactorFileError(f"{len(values)} values instead of {len(HEADER)}: {line!r}")
        if MISSING & set(values):
            continue
        if max(abs(v) for v in values) > MAX_MOVE:
            raise FactorFileError(f"not daily returns in percent: {line!r}")
        days.append(day)
        rows.append([v / 100 for v in values])
    if not days:
        raise FactorFileError("no daily factor returns in the file" if started else "no header row")
    frame = pd.DataFrame(rows, index=pd.DatetimeIndex(days), columns=FACTOR_COLUMNS)
    if not (frame.index.is_monotonic_increasing and frame.index.is_unique):
        raise FactorFileError("the days are not in order")
    return frame


def unzip(content: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            members = [m for m in z.infolist() if m.filename.lower().endswith(".csv")]
            if len(members) != 1 or members[0].file_size > MAX_BYTES:
                raise FactorFileError("expected one CSV file in the archive")
            return z.read(members[0]).decode("latin-1")
    except zipfile.BadZipFile as exc:
        raise FactorFileError("not a zip file") from exc


class FrenchFactorProvider:
    name = "french"

    def __init__(
        self, client: httpx.Client | None = None, waits: tuple[float, ...] = RETRY_WAITS
    ) -> None:
        self.client = client or public_client()
        self.waits = waits

    def fetch(self) -> pd.DataFrame:
        return parse_daily(unzip(get_with_retry(self.client, URL, waits=self.waits).content))
