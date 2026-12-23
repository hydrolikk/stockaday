from datetime import datetime

import pytest

from jobs.universe.directory import DirectoryFormatError, parse, parse_nasdaq


def test_parses_rows_flags_and_footer(sample_text: str) -> None:
    d = parse(sample_text, min_rows=1)
    assert d.created_at == datetime(2026, 12, 14, 12, 11)
    ko = next(r for r in d.rows if r.act_symbol == "KO")
    assert ko.exchange == "N" and not ko.etf and not ko.test_issue
    assert ko.security_name == "Coca-Cola Company (The) Common Stock"
    assert all(not r.act_symbol.startswith("File Creation") for r in d.rows)


def test_nyse_filter(sample_text: str) -> None:
    d = parse(sample_text, min_rows=1)
    assert {r.exchange for r in d.nyse()} == {"N"}
    assert "ZZZTX" not in {r.act_symbol for r in d.nyse()}  # exchange F


def test_whitespace_in_names_is_normalized() -> None:
    text = (
        "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\n"
        "AA|Alcoa  Corporation Common Stock |N|AA|N|100|N|AA\n"
    )
    assert parse(text, min_rows=1).rows[0].security_name == "Alcoa Corporation Common Stock"


def test_rejects_changed_header() -> None:
    with pytest.raises(DirectoryFormatError, match="header"):
        parse("Symbol|Name\nA|Agilent\n", min_rows=1)


def test_rejects_wrong_field_count() -> None:
    text = (
        "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\n"
        "AA|Alcoa|N|AA|N|100\n"
    )
    with pytest.raises(DirectoryFormatError, match="8 fields"):
        parse(text, min_rows=1)


def test_rejects_bad_flag() -> None:
    text = (
        "ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol\n"
        "AA|Alcoa|N|AA|X|100|N|AA\n"
    )
    with pytest.raises(DirectoryFormatError, match="ETF"):
        parse(text, min_rows=1)


def test_rejects_truncated_file(sample_text: str) -> None:
    with pytest.raises(DirectoryFormatError, match="expected at least"):
        parse(sample_text)  # default minimum is 1,000 rows


def test_parses_the_nasdaq_file(nasdaq_text: str) -> None:
    d = parse_nasdaq(nasdaq_text, min_rows=1)
    assert d.created_at == datetime(2026, 12, 22, 18, 1)
    by = {r.act_symbol: r for r in d.rows}
    aapl = by["AAPL"]
    assert (aapl.security_name, aapl.exchange, aapl.tier) == ("Apple Inc. - Common Stock", "Q", "Q")
    assert not aapl.etf and not aapl.test_issue
    assert by["AAAP"].etf and by["ZXYZ.A"].test_issue
    assert by["SEVN"].security_name == "Seven Hills Realty Trust - Common Stock"  # one space
    assert all(not r.act_symbol.startswith("File Creation") for r in d.rows)


def test_new_listings_come_by_tier(sample_text: str, nasdaq_text: str) -> None:
    ko = next(r for r in parse(sample_text, min_rows=1).rows if r.act_symbol == "KO")
    by = {r.act_symbol: r for r in parse_nasdaq(nasdaq_text, min_rows=1).rows}
    # The NYSE, then Nasdaq's Global Select, Global and Capital markets.
    assert [r.rank for r in (ko, by["AAPL"], by["AAPG"], by["PCT"])] == [0, 1, 2, 3]


def test_next_shares_count_as_etfs(nasdaq_text: str) -> None:
    text = nasdaq_text.replace(
        "AAPL|Apple Inc. - Common Stock|Q|N|N|40|N|N", "AAPL|Some NextShares|Q|N|N|100|N|Y"
    )
    by = {r.act_symbol: r for r in parse_nasdaq(text, min_rows=1).rows}
    assert by["AAPL"].etf


def test_the_two_files_cannot_be_swapped(sample_text: str, nasdaq_text: str) -> None:
    with pytest.raises(DirectoryFormatError, match="header"):
        parse(nasdaq_text, min_rows=1)
    with pytest.raises(DirectoryFormatError, match="header"):
        parse_nasdaq(sample_text, min_rows=1)
    with pytest.raises(DirectoryFormatError, match="expected at least"):
        parse_nasdaq(nasdaq_text)
