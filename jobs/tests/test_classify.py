"""Golden classification of real rows from otherlisted.txt and nasdaqlisted.txt
(fixtures/otherlisted_sample.txt and fixtures/nasdaqlisted_sample.txt)."""

import pytest

from jobs.universe.classify import SecFacts, classify, unit_companies
from jobs.universe.directory import DirectoryRow, parse, parse_nasdaq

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


NASDAQ_EXPECTED = {
    "AAPL": "common",
    "MSFT": "common",
    "GOOG": "common",  # "Class C Capital Stock"
    "GOOGL": "common",
    "LULU": "common",
    "ASML": "common",  # "New York Registry Shares"
    "LOGI": "common",  # "Registered Shares"
    "SHOP": "common",
    "AAPG": "common",  # "American Depository Shares", as Nasdaq spells it
    "KSPI": "common",
    "ARLP": "common",  # partnerships: common units are their shares, not SPAC units
    "IEP": "common",
    "MARPS": "common",
    "GOOD": "common",  # a REIT
    "GAIN": "common",  # a business development company
    "SEVN": "common",
    "SAIQ": "common",
    "CEPO": "common",  # a SPAC only its SEC industry code gives away
    "CEPF": "common",
    # exclusions
    "ZXYZ.A": "test_issue",
    "AAAP": "etf",
    "AACIW": "warrant",
    "AACOW": "warrant",
    "DMIIR": "right",
    "DMIIU": "unit",
    "CXIIU": "unit",
    "PCTTU": "unit",
    "BTSGU": "unit",
    "HTOEU": "unit",
    "DMII": "spac",  # "Acquisition II Corp."
    "PACH": "spac",
    "FBLL": "spac",  # "… SPAC Inc."
    "XSLL": "spac",
    "HVMC": "spac",
    "CXII": "spac",  # nothing in the name, but its units are listed
    "PCT": "spac",  # not one any more: db/migrations/0032_nasdaq.sql includes it by hand
    "AGNCP": "preferred",
    "CHAD": "preferred",
    "CHSCN": "preferred",
    "AIRTP": "preferred",
    "WAFDP": "preferred",  # "Depositary Shares" alone: of a preferred series
    "CDZIP": "preferred",
    "ADAMG": "debt",
    "CGO": "closed_end_fund",
    "BANX": "closed_end_fund",
    "ARCC": "closed_end_fund",  # Nasdaq's label; 0032_nasdaq.sql includes it by hand
}


@pytest.fixture
def nasdaq(nasdaq_text: str) -> dict[str, DirectoryRow]:
    return {r.act_symbol: r for r in parse_nasdaq(nasdaq_text, min_rows=1).rows}


def test_golden_nasdaq_classification(nasdaq: dict[str, DirectoryRow]) -> None:
    units = unit_companies(nasdaq.values())
    assert "Churchill Capital Corp XII" in units and "Icahn Enterprises L.P." not in units
    assert {s: classify(r, with_units=units).kind for s, r in nasdaq.items()} == NASDAQ_EXPECTED


def test_sec_industry_code_beats_the_units_hint(nasdaq: dict[str, DirectoryRow]) -> None:
    units = unit_companies(nasdaq.values())
    plastics, blank_check = SecFacts(2821, False), SecFacts(6770, False)
    assert classify(nasdaq["PCT"], sec=plastics, with_units=units).included
    assert classify(nasdaq["CEPO"], sec=blank_check).kind == "spac"


def test_other_exchanges_stay_out() -> None:
    row = DirectoryRow("ZZZ", "Zed Inc. Common Stock", "A", "ZZZ", False, False)
    assert classify(row).kind == "other_exchange"
