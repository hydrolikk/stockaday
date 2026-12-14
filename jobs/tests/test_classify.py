"""Golden classification of real rows from otherlisted.txt (fixtures/otherlisted_sample.txt)."""

import pytest

from jobs.universe.classify import classify
from jobs.universe.directory import DirectoryRow, parse

EXPECTED = {
    # common stocks, including REITs, MLPs, royalty trusts, share classes and ADRs
    "A": "common",
    "AA": "common",
    "KO": "common",
    "BRK.A": "common",
    "BRK.B": "common",
    "BF.B": "common",
    "MKC.V": "common",
    "UHAL.B": "common",
    "PBR.A": "common",  # ADS representing preferred shares: Petrobras' main US listing
    "ITUB": "common",  # same for Itaú
    "AMX": "common",  # ADS "representing the right to receive" shares: not a right
    "VLRS": "common",  # ADS representing participation certificates: not debt
    "O": "common",
    "CLDT": "common",
    "CRT": "common",
    "EPD": "common",
    "AB": "common",
    "OHI": "common",  # Omega Healthcare Investors (REIT), not a fund
    "BLK": "common",
    "IVZ": "common",
    "VRTS": "common",  # fund sponsors themselves
    # exclusions
    "CBO": "test_issue",
    "ACLO": "etf",
    "BAC$K": "preferred",
    "DCOM$": "preferred",
    "TFIN$": "preferred",
    "BMNP": "preferred",
    "AAC": "spac",
    "AAC.W": "warrant",
    "OXY.W": "warrant",
    "NE.A": "warrant",
    "AIIA.U": "unit",
    "DUKU": "unit",
    "AIIA.R": "right",
    "CELG.R": "right",
    "ABXL": "debt",
    "EAI": "debt",
    "GJO": "debt",
    "CCZ": "debt",
    "KTH": "preferred",  # trust preferred (CorTS)
    "ADX": "closed_end_fund",
    "BHK": "closed_end_fund",
    "GAB": "closed_end_fund",
    "RVT": "closed_end_fund",
    "FFC": "closed_end_fund",
    "HQH": "closed_end_fund",
    "OIA": "closed_end_fund",
    "DNP": "closed_end_fund",
    "ASA": "closed_end_fund",
}


@pytest.fixture(scope="module")
def rows(sample_text: str) -> dict[str, DirectoryRow]:
    return {r.act_symbol: r for r in parse(sample_text, min_rows=1).nyse()}


@pytest.fixture(scope="module")
def sample_text() -> str:
    from pathlib import Path

    return (Path(__file__).parent / "fixtures" / "otherlisted_sample.txt").read_text()


def test_fixture_covers_expectations(rows: dict[str, DirectoryRow]) -> None:
    assert set(EXPECTED) == set(rows)


@pytest.mark.parametrize("symbol,kind", sorted(EXPECTED.items()))
def test_golden_classification(rows: dict[str, DirectoryRow], symbol: str, kind: str) -> None:
    result = classify(rows[symbol])
    assert result.kind == kind, f"{symbol}: {rows[symbol].security_name} -> {result}"
    assert result.included == (kind == "common")
    assert (result.reason is None) == (kind == "common")


def test_overrides_win(rows: dict[str, DirectoryRow]) -> None:
    overrides = {"ADX": ("include", "reviewed"), "KO": ("exclude", "testing")}
    assert classify(rows["ADX"], overrides).included
    ko = classify(rows["KO"], overrides)
    assert ko.kind == "manual_exclude" and ko.reason == "override: testing"
