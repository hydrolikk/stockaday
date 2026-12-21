"""Parse SEC JSON: company submissions (filing lists) and companyfacts (XBRL values)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any

from jobs.financials import concepts as fin
from jobs.sec import forms

ARCHIVES = "https://www.sec.gov/Archives/edgar/data"


@dataclass(frozen=True)
class Filing:
    accession_no: str
    cik: int
    form_type: str
    is_amendment: bool
    accepted_at: datetime  # UTC
    report_date: date | None
    items: list[str]
    is_earnings: bool
    title: str
    url: str


@dataclass(frozen=True)
class OlderPage:
    name: str  # 'CIK0000021344-submissions-001.json'
    filing_from: date
    filing_to: date


@dataclass(frozen=True)
class InsiderRef:
    """A Form 4 in the company's list (SPEC §6.8): read later by jobs.insiders."""

    accession_no: str
    cik: int
    accepted_at: datetime
    document: str  # the raw XML's file name in the filing folder


@dataclass
class Company:
    cik: int
    name: str
    entity_type: str | None
    sic_code: int | None
    sic_description: str | None
    tickers: list[str]
    latest_annual_form: str | None
    is_foreign_filer: bool
    files_ncsr: bool
    filings: list[Filing] = field(default_factory=list)  # kept forms only, newest first
    older_pages: list[OlderPage] = field(default_factory=list)
    insider_refs: list[InsiderRef] = field(default_factory=list)  # Form 4s, newest first


def _date(s: str | None) -> date | None:
    return date.fromisoformat(s) if s else None


def _accepted(s: str) -> datetime:
    # '2026-10-27T10:58:13.000Z' — genuinely UTC (checked against KO's 06:58 ET releases).
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(UTC)


def filing_url(cik: int, accession_no: str, primary_document: str) -> str:
    folder = f"{ARCHIVES}/{cik}/{accession_no.replace('-', '')}"
    return (
        f"{folder}/{primary_document}" if primary_document else f"{folder}/{accession_no}-index.htm"
    )


def _rows(columns: dict[str, list[Any]]) -> list[dict[str, Any]]:
    n = len(columns["accessionNumber"])
    return [{k: v[i] for k, v in columns.items() if len(v) == n} for i in range(n)]


def parse_filing_rows(columns: dict[str, list[Any]], cik: int) -> list[Filing]:
    """Filings of the kept forms from one column-oriented table ('recent' or an older page)."""
    out: list[Filing] = []
    for r in _rows(columns):
        form = r["form"]
        if form not in forms.FORMS:
            continue
        items = [i.strip() for i in (r.get("items") or "").split(",") if i.strip()]
        report_date = _date(r.get("reportDate"))
        out.append(
            Filing(
                accession_no=r["accessionNumber"],
                cik=cik,
                form_type=form,
                is_amendment=forms.is_amendment(form),
                accepted_at=_accepted(r["acceptanceDateTime"]),
                report_date=report_date,
                items=items,
                is_earnings=form == "8-K" and forms.EARNINGS_ITEM in items,
                title=forms.filing_title(form, items, report_date),
                url=filing_url(cik, r["accessionNumber"], r.get("primaryDocument") or ""),
            )
        )
    return out


def parse_insider_refs(columns: dict[str, list[Any]], cik: int) -> list[InsiderRef]:
    """The Form 4s (not their amendments) in one column-oriented table. The primary document
    is the XSL-rendered view, 'xslF345X06/form4.xml'; the raw XML has the same name at the
    top of the folder."""
    return [
        InsiderRef(
            accession_no=r["accessionNumber"],
            cik=cik,
            accepted_at=_accepted(r["acceptanceDateTime"]),
            document=(r.get("primaryDocument") or "").rsplit("/", 1)[-1],
        )
        for r in _rows(columns)
        if r["form"] == "4" and (r.get("primaryDocument") or "").endswith(".xml")
    ]


def parse_submissions(payload: dict[str, Any]) -> Company:
    cik = int(payload["cik"])
    recent = payload["filings"]["recent"]
    all_forms: list[str] = recent["form"]  # newest first
    annual = next((f for f in all_forms if f in forms.ANNUAL_FORMS), None)
    # With no annual report yet (a recent listing), 6-Ks mark a foreign issuer: only they file them.
    foreign = annual in forms.FOREIGN_ANNUAL_FORMS if annual is not None else "6-K" in all_forms
    sic = str(payload.get("sic") or "").strip()
    return Company(
        cik=cik,
        name=payload.get("name") or "",
        entity_type=payload.get("entityType") or None,
        sic_code=int(sic) if sic.isdigit() else None,
        sic_description=payload.get("sicDescription") or None,
        tickers=list(payload.get("tickers") or []),
        latest_annual_form=annual,
        is_foreign_filer=foreign,
        files_ncsr=any(f in forms.NCSR_FORMS for f in all_forms),
        filings=parse_filing_rows(recent, cik),
        insider_refs=parse_insider_refs(recent, cik),
        older_pages=[
            OlderPage(
                p["name"], date.fromisoformat(p["filingFrom"]), date.fromisoformat(p["filingTo"])
            )
            for p in payload["filings"].get("files", [])
        ],
    )


# --- companyfacts -------------------------------------------------------------------------

# (taxonomy, XBRL concept, unit) -> our concept name. The key stats' three concepts, then the
# statement items behind the financial ratios (SPEC §6.4), every tag of every item.
CONCEPTS = {
    ("dei", "EntityCommonStockSharesOutstanding", "shares"): "shares_outstanding",
    ("us-gaap", "EarningsPerShareDiluted", "USD/shares"): "eps_diluted",
    ("us-gaap", "EarningsPerShareBasic", "USD/shares"): "eps_basic",
} | {(fin.TAXONOMY, tag, fin.UNIT): concept for concept, tag in fin.all_tags()}


REPORT_FORMS = frozenset({"10-K", "10-Q", "10-K/A", "10-Q/A"})


@dataclass(frozen=True)
class Fact:
    concept: str
    period_start: date | None
    period_end: date
    value: float
    unit: str
    form: str
    fiscal_period: str | None
    filed: date
    accession_no: str
    tag: str = ""  # 'us-gaap:Revenues'


def parse_companyfacts(payload: dict[str, Any], since: date | None = None) -> list[Fact]:
    """Facts for our concepts, with period_end on or after `since`. A fact repeated under the
    same key (same tag, same period, same filing) is kept once; for statement items, only the
    most recently filed value of each period is kept."""
    out: dict[tuple[Any, ...], Fact] = {}
    facts = payload.get("facts", {})
    for (taxonomy, name, unit), concept in CONCEPTS.items():
        tag = f"{taxonomy}:{name}"
        for x in facts.get(taxonomy, {}).get(name, {}).get("units", {}).get(unit, []):
            end = date.fromisoformat(x["end"])
            if since is not None and end < since:
                continue
            if (
                taxonomy == fin.TAXONOMY
                and concept in fin.CONCEPTS
                and (x.get("form") not in REPORT_FORMS)
            ):
                continue  # statement items come from annual and quarterly reports only
            f = Fact(
                concept=concept,
                period_start=_date(x.get("start")),
                period_end=end,
                value=float(x["val"]),
                unit=unit,
                form=x.get("form") or "",
                fiscal_period=x.get("fp"),
                filed=date.fromisoformat(x["filed"]),
                accession_no=x["accn"],
                tag=tag,
            )
            if concept in fin.CONCEPTS:
                # Statement items: only the most recently filed value of each period is ever
                # used (restatements win), so older copies from comparative columns are dropped.
                key: tuple[Any, ...] = (tag, f.period_start, f.period_end)
                kept = out.get(key)
                if kept is not None and (kept.filed, kept.accession_no) >= (
                    f.filed,
                    f.accession_no,
                ):
                    continue
            else:
                key = (tag, f.period_start, f.period_end, f.accession_no)
            out[key] = f
    return list(out.values())
