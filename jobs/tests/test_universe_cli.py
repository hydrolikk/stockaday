"""End to end: the universe job as run from the command line, with local files."""

import csv
import json
from pathlib import Path
from typing import Any

import psycopg
import pytest

from jobs.universe.__main__ import main

FIXTURES = Path(__file__).parent / "fixtures"


def full_size_file(tmp_path: Path, drop: str | None = None, add: str | None = None) -> Path:
    """The sample rows plus 1,000 non-NYSE filler rows, so it passes the size check."""
    lines = (FIXTURES / "otherlisted_sample.txt").read_text().splitlines()
    header, body, footer = lines[0], lines[1:-1], lines[-1]
    if drop:
        body = [ln for ln in body if not ln.startswith(drop + "|")]
    if add:
        body.append(add)
    filler = [f"F{i:04d}|Filler {i} Common Stock|A|F{i:04d}|N|100|N|F{i:04d}" for i in range(1000)]
    path = tmp_path / "otherlisted.txt"
    path.write_text("\n".join([header, *body, *filler, footer]) + "\n")
    return path


def full_size_nasdaq(tmp_path: Path) -> Path:
    """The same for nasdaqlisted.txt; the filler rows are ETFs."""
    header, *body, footer = (FIXTURES / "nasdaqlisted_sample.txt").read_text().splitlines()
    filler = [f"Q{i:04d}|Filler {i} ETF|G|N|N|100|Y|N" for i in range(1000)]
    path = tmp_path / "nasdaqlisted.txt"
    path.write_text("\n".join([header, *body, *filler, footer]) + "\n")
    return path


@pytest.fixture
def env(database_url: str, monkeypatch: pytest.MonkeyPatch, conn: psycopg.Connection[Any]) -> None:
    monkeypatch.setenv("DATABASE_URL", database_url)


def test_two_days_from_the_command_line(
    env: None, conn: psycopg.Connection[Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    sec = FIXTURES / "company_tickers_exchange_sample.json"
    report = tmp_path / "report.csv"
    day1, nasdaq = full_size_file(tmp_path), full_size_nasdaq(tmp_path)
    assert (
        main(
            [
                "--file",
                str(day1),
                "--nasdaq-file",
                str(nasdaq),
                "--sec-file",
                str(sec),
                "--date",
                "2026-12-14",
                "--report",
                str(report),
            ]
        )
        == 0
    )
    out = capsys.readouterr().out
    assert "NYSE kept (common)" in out and "Nasdaq kept (common)" in out and "initial load" in out

    rows = list(csv.DictReader(report.open()))
    by_symbol = {r["act_symbol"]: r for r in rows}
    assert by_symbol["KO"]["included"] == "True" and by_symbol["KO"]["cik"] == "21344"
    assert by_symbol["BAC$K"]["classification"] == "preferred"
    assert by_symbol["AAPL"]["included"] == "True" and by_symbol["AAPL"]["exchange"] == "Nasdaq"

    day2 = full_size_file(
        tmp_path, drop="AA", add="NEWC|New Company Inc. Common Stock|N|NEWC|N|100|N|NEWC"
    )
    assert (
        main(
            [
                "--file",
                str(day2),
                "--nasdaq-file",
                str(nasdaq),
                "--sec-file",
                str(sec),
                "--date",
                "2026-12-15",
                "--report",
                str(report),
            ]
        )
        == 0
    )
    out = capsys.readouterr().out
    assert "listed 1: NEWC" in out and "delisted ['AA']" in out

    runs = conn.execute("SELECT job, status, stats FROM job_runs ORDER BY run_id").fetchall()
    assert [(j, s) for j, s, _ in runs] == [("universe", "success"), ("universe", "success")]
    assert runs[1][2]["delisted"] == ["AA"]
    assert json.dumps(runs[1][2])  # stats are valid JSON


def test_failed_run_is_recorded(env: None, conn: psycopg.Connection[Any], tmp_path: Path) -> None:
    conn.execute(
        "INSERT INTO securities (ticker, name, first_listed_seen)"
        " SELECT 'S' || g, 'x', '2026-01-01' FROM generate_series(1, 300) g"
    )
    conn.execute(
        "INSERT INTO directory_current VALUES ('S1','x','S1',false,false,'common',NULL,"
        "'2026-01-01')"
    )
    conn.commit()
    with pytest.raises(Exception, match="would be delisted"):
        main(
            [
                "--file",
                str(full_size_file(tmp_path)),
                "--nasdaq-file",
                str(full_size_nasdaq(tmp_path)),
                "--no-sec",
                "--date",
                "2026-12-14",
                "--report",
                str(tmp_path / "r.csv"),
            ]
        )
    status, error = conn.execute("SELECT status, error FROM job_runs").fetchone() or (None, None)
    assert status == "failed" and "TooManyRemovals" in (error or "")


def test_one_file_alone_is_refused(env: None, tmp_path: Path) -> None:
    with pytest.raises(SystemExit):  # it would delist every stock of the other exchange
        main(["--file", str(full_size_file(tmp_path)), "--no-sec"])
