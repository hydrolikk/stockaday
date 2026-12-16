"""Parsing SEC submissions and companyfacts, from recorded fixtures (SPEC §2.2, §7.1)."""

import json
from datetime import UTC, date, datetime
from typing import Any

import pytest

from jobs.sec.forms import filing_title
from jobs.sec.parse import parse_companyfacts, parse_filing_rows, parse_submissions
from jobs.tests.conftest import FIXTURES

SEC = FIXTURES / "sec"


def load(kind: str, name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((SEC / f"{kind}_{name}.json").read_text())
    return data


def test_ko_company_and_filings() -> None:
    ko = parse_submissions(load("submissions", "ko"))
    assert (ko.cik, ko.sic_code, ko.latest_annual_form) == (21344, 2080, "10-K")
    assert not ko.is_foreign_filer and not ko.files_ncsr
    assert ko.tickers == ["KO"]
    forms = {f.form_type for f in ko.filings}
    assert forms == {"8-K", "10-Q", "10-K", "10-Q/A"}  # Form 4, 144, proxies etc. dropped
    assert [p.name for p in ko.older_pages] == [
        "CIK0000021344-submissions-001.json",
        "CIK0000021344-submissions-002.json",
    ]


def test_ko_earnings_release() -> None:
    ko = parse_submissions(load("submissions", "ko"))
    f = next(f for f in ko.filings if f.accession_no == "0001628280-26-067403")
    assert f.form_type == "8-K" and f.items == ["2.02", "9.01"] and f.is_earnings
    assert f.title == "8-K — Earnings release (Item 2.02)"
    assert f.accepted_at == datetime(2026, 10, 27, 10, 58, 13, tzinfo=UTC)
    assert f.url == (
        "https://www.sec.gov/Archives/edgar/data/21344/000162828026067403/ko-20261027.htm"
    )
    earnings = [f for f in ko.filings if f.is_earnings]
    assert len(earnings) == 32 and all(f.form_type == "8-K" for f in earnings)
    # Not every 8-K is an earnings release.
    assert not next(f for f in ko.filings if f.items == ["5.02", "9.01"]).is_earnings


def test_amendments_are_flagged() -> None:
    ko = parse_submissions(load("submissions", "ko"))
    amended = [f for f in ko.filings if f.is_amendment]
    assert [f.form_type for f in amended] == ["10-Q/A"]
    assert amended[0].title == "10-Q/A — Amended quarterly report for the period ended 29 Mar 2024"
    brk = parse_submissions(load("submissions", "brk"))
    brk_amended = [f for f in brk.filings if f.is_amendment]
    assert brk_amended and all(not f.is_earnings for f in brk_amended)


@pytest.mark.parametrize(("name", "annual"), [("tsm_20f", "20-F"), ("cnq_40f", "40-F")])
def test_foreign_filers(name: str, annual: str) -> None:
    c = parse_submissions(load("submissions", name))
    assert c.latest_annual_form == annual and c.is_foreign_filer
    sixk = [f for f in c.filings if f.form_type == "6-K"]
    assert sixk and all(not f.is_earnings and f.items == [] for f in sixk)
    assert sixk[0].title == "6-K — Report of a foreign issuer"


def test_brk_is_one_cik_for_two_tickers() -> None:
    brk = parse_submissions(load("submissions", "brk"))
    assert brk.cik == 1067983 and set(brk.tickers) == {"BRK-A", "BRK-B"}
    assert brk.sic_code == 6331 and not brk.is_foreign_filer


def _table(**overrides: list[Any]) -> dict[str, list[Any]]:
    base: dict[str, list[Any]] = {
        "accessionNumber": ["0000000001-26-000001"],
        "filingDate": ["2026-05-01"],
        "reportDate": [""],
        "acceptanceDateTime": ["2026-05-01T12:00:00.000Z"],
        "form": ["6-K"],
        "items": [""],
        "primaryDocument": [""],
    }
    return base | overrides


def test_no_annual_report_yet() -> None:
    def company(forms: list[str]) -> dict[str, Any]:
        n = len(forms)
        t = _table(form=forms)
        t = {k: v * n if k != "form" else v for k, v in t.items()}
        return {"cik": "1", "name": "X", "sic": "", "filings": {"recent": t, "files": []}}

    assert parse_submissions(company(["6-K", "6-K"])).is_foreign_filer  # new foreign listing
    assert not parse_submissions(company(["10-Q", "8-K"])).is_foreign_filer
    fund = parse_submissions(company(["N-CSR", "N-CSRS"]))
    assert fund.files_ncsr and fund.sic_code is None and fund.filings == []


def test_missing_primary_document_links_to_the_index() -> None:
    [f] = parse_filing_rows(_table(), 1)
    assert f.url == (
        "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/0000000001-26-000001-index.htm"
    )


@pytest.mark.parametrize(
    ("form", "items", "report", "title"),
    [
        ("8-K", ["5.02", "9.01"], None, "8-K — Directors or officers change (Item 5.02)"),
        ("8-K", ["9.01", "2.02", "7.01"], None, "8-K — Earnings release (Item 2.02) + 1 more item"),
        (
            "8-K",
            ["5.02", "5.07", "9.01"],
            None,
            "8-K — Directors or officers change (Item 5.02) + 1 more item",
        ),
        (
            "8-K",
            ["1.01", "2.03", "8.01"],
            None,
            "8-K — Material agreement (Item 1.01) + 2 more items",
        ),
        ("8-K", ["9.01"], None, "8-K — Current report"),
        ("8-K", [], None, "8-K — Current report"),
        ("8-K", ["7.99"], None, "8-K — Item 7.99 (Item 7.99)"),
        ("8-K/A", ["2.02"], None, "8-K/A — Amended current report"),
        ("10-K", [], date(2025, 12, 31), "10-K — Annual report for the period ended 31 Dec 2025"),
        ("40-F", [], None, "40-F — Annual report (Canadian issuer)"),
    ],
)
def test_titles(form: str, items: list[str], report: date | None, title: str) -> None:
    assert filing_title(form, items, report) == title


def test_ko_companyfacts() -> None:
    facts = parse_companyfacts(load("companyfacts", "ko"), since=date(2025, 1, 1))
    q3 = [f for f in facts if f.concept == "eps_diluted" and f.period_start == date(2026, 7, 4)]
    assert [(f.period_end, f.value, f.form, f.filed) for f in q3] == [
        (date(2026, 10, 2), 0.93, "10-Q", date(2026, 10, 28))
    ]
    shares = [f for f in facts if f.concept == "shares_outstanding"]
    assert all(f.period_start is None and f.unit == "shares" for f in shares)
    assert max(shares, key=lambda f: f.period_end).value == 4301902335
    assert all(f.period_end >= date(2025, 1, 1) for f in facts)


def test_foreign_filers_have_no_us_gaap_eps() -> None:
    for name in ("tsm_20f", "cnq_40f"):
        concepts = {f.concept for f in parse_companyfacts(load("companyfacts", name))}
        assert concepts == {"shares_outstanding"}


def test_statement_items_keep_their_tag_and_latest_filing() -> None:
    payload = {"facts": {"us-gaap": {
        "Revenues": {"units": {"USD": [
            {"start": "2024-01-01", "end": "2024-12-31", "val": 100, "accn": "a24", "fy": 2024,
             "fp": "FY", "form": "10-K", "filed": "2025-02-20"},
            {"start": "2024-01-01", "end": "2024-12-31", "val": 90, "accn": "a25", "fy": 2025,
             "fp": "FY", "form": "10-K", "filed": "2026-02-20"},  # restated, wins
            {"start": "2024-01-01", "end": "2024-12-31", "val": 95, "accn": "s1", "fy": 2025,
             "fp": "FY", "form": "S-1", "filed": "2026-05-01"},  # not a periodic report
        ]}},
        "SalesRevenueNet": {"units": {"USD": [
            {"start": "2024-01-01", "end": "2024-12-31", "val": 101, "accn": "a24", "fy": 2024,
             "fp": "FY", "form": "10-K", "filed": "2025-02-20"},
        ]}},
        "InventoryNet": {"units": {"EUR": [  # not USD
            {"end": "2024-12-31", "val": 7, "accn": "a24", "fy": 2024, "fp": "FY", "form": "10-K",
             "filed": "2025-02-20"},
        ]}},
    }}}  # fmt: skip
    facts = sorted(parse_companyfacts(payload), key=lambda f: f.tag)
    assert [(f.concept, f.tag, f.value, f.accession_no) for f in facts] == [
        ("revenue", "us-gaap:Revenues", 90, "a25"),
        ("revenue", "us-gaap:SalesRevenueNet", 101, "a24"),
    ]
