"""Decide which NYSE directory rows are common stocks (SPEC §2.1).

Rules run in order; the first match gives the exclusion kind and reason. Anything that
matches no rule is 'common'. These are name heuristics: review
reports/universe_classification.csv and correct mistakes with universe_overrides.
From milestone 4, SEC data adds exact checks after the name rules: industry code (SIC) 6770
marks a SPAC, and N-CSR filings mark a registered fund. They apply once the sec job has
fetched the company, i.e. from the universe run after it.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass

from jobs.universe.directory import DirectoryRow

COMMON = "common"


@dataclass(frozen=True)
class Classification:
    kind: str
    reason: str | None = None

    @property
    def included(self) -> bool:
        return self.kind == COMMON


def _rx(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.IGNORECASE)


ADR = _rx(r"american depositary|\bad[sr]s?\b|depositary receipt")
COMMON_WORDS = _rx(r"common (stock|shares?)\b|ordinary shares?")

WARRANT = _rx(r"\bwarrants?\b")
UNIT = _rx(
    r"\bunits?,? each (consisting|representing)|\bcorporate units\b|\bequity units\b"
    r"|\btangible equity units\b"
)
RIGHT = _rx(r"\brights\b|contingent value right")
PREFERRED = _rx(r"\bpreferred\b|\bpreference shares\b")
DEBT = _rx(
    r"\bnotes?\b|\bdebentures?\b|\bdue \d{4}\b|\bzones\b|trust securities"
    r"|\bcertificates\b|\bstrats\b|\bcorts\b|\bsenior secured\b"
)
BONDS = _rx(r"\bbonds?\b")
SPAC = _rx(
    r"\bacquisition (corp|corporation|company|co\b|inc|ltd|limited|group)"
    r"|\bmerger corp|\bblank check"
)

FUND_WORD = _rx(r"\bfund\b")
FUND_NAME = _rx(
    r"\bterm trust\b|\bmunicipal\b|\bfloating rate income\b|\bincome trust\b"
    r"|\bdividend trust\b|\bequity trust\b|\bbond trust\b|\bopportunities trust\b"
    r"|\bcredit allocation\b|\bcapital allocation\b|\bstrategic income\b|\bhigh income\b"
    r"|\bpremium income\b|\bincome opportunit|\bduration income\b|\bsenior income\b"
    r"|\bmulti-sector income\b|\bsciences trust\b|\btechnology trust\b|\bresources trust\b"
    r"|\butility trust\b|\bmulti-media trust\b|\bwellness trust\b|\bvalue trust\b"
    r"|\buniversal trust\b|\bgold & income\b|\btotal return trust\b"
    r"|\bopportunity trust\b|\broyce\b.*\btrust\b|general american investors|source capital, inc"
    r"|barings (corporate|participation) investors|central securities"
    r"|abrdn (healthcare|life sciences) investors|adams diversified|tri-continental"
    r"|gold and precious metals"
)
FUND_SPONSOR = _rx(
    r"^(the )?(blackrock|eaton vance|gabelli|gamco|nuveen|pimco|western asset|invesco|abrdn"
    r"|virtus|cohen & steers|calamos|guggenheim|mfs|john hancock|allspring|neuberger"
    r"|templeton|tekla|kayne anderson|tortoise|pgim|first trust|saba|highland|flaherty"
    r"|royce|liberty all-star|adams|dws|clough|bancroft|ellsworth|source capital"
    r"|general american investors|central securities|tri-continental|doubleline|putnam"
    r"|mainstay|eagle point|oxford lane|xai|angel oak financial|sound point|pearl diver"
    r"|nuveen|franklin universal|ellington credit|aberdeen|voya|wells fargo income"
    r"|morgan stanley (china|emerging|india)|mexico fund|swiss helvetia|asa )"
)
FUND_SHAPE = _rx(r"\btrust\b|\bincome\b|beneficial interest|\bcompany\b|common shares|limited\b")
# Real estate, royalty trusts and banks whose names look fund-like.
NOT_A_FUND = _rx(
    r"realty|\breit\b|real estate|propert|mortgage trust|lodging|hospitality"
    r"|royalty|bancshares|\bbank\b"
)
# Fund sponsors' own listed companies (BlackRock, Inc.; Invesco Ltd; Virtus Investment Partners).
OPERATING_COMPANY = _rx(r"\b(inc|ltd|corporation|partners, inc)\.?,? (class a )?common stock$")


def _suffix(symbol: str) -> str:
    return symbol.split(".", 1)[1] if "." in symbol else ""


def _is_fund(name: str) -> bool:
    if FUND_WORD.search(name):
        return True
    if NOT_A_FUND.search(name):
        return False
    if FUND_NAME.search(name):
        return True
    return bool(
        FUND_SPONSOR.search(name) and FUND_SHAPE.search(name) and not OPERATING_COMPANY.search(name)
    )


Rule = tuple[str, str, Callable[[DirectoryRow], bool]]

RULES: list[Rule] = [
    ("test_issue", "Test Issue = Y", lambda r: r.test_issue),
    ("etf", "ETF = Y", lambda r: r.etf),
    ("not_nyse", "Exchange is not N", lambda r: r.exchange != "N"),
    ("preferred", "'$' in symbol (preferred series)", lambda r: "$" in r.act_symbol),
    ("warrant", "warrant suffix .W/.WS", lambda r: _suffix(r.act_symbol) in {"W", "WS", "WT"}),
    ("unit", "unit suffix .U", lambda r: _suffix(r.act_symbol) in {"U", "UN"}),
    ("right", "rights suffix .R", lambda r: _suffix(r.act_symbol) in {"R", "RT"}),
    ("warrant", "name mentions warrants", lambda r: bool(WARRANT.search(r.security_name))),
    ("unit", "name describes units", lambda r: bool(UNIT.search(r.security_name))),
    ("right", "name describes rights", lambda r: bool(RIGHT.search(r.security_name))),
    # ADRs that represent preferred shares (e.g. Itaú, Petrobras PBR.A) are the company's
    # main US listing, so they stay in.
    (
        "preferred",
        "name describes preferred stock",
        lambda r: bool(PREFERRED.search(r.security_name))
        and not ADR.search(r.security_name)
        and not COMMON_WORDS.search(r.security_name)
        and not FUND_WORD.search(r.security_name),
    ),
    (
        "debt",
        "name describes notes/debentures/structured products",
        lambda r: bool(DEBT.search(r.security_name))
        and not COMMON_WORDS.search(r.security_name)
        and not ADR.search(r.security_name),
    ),
    ("closed_end_fund", "name looks like a closed-end fund", lambda r: _is_fund(r.security_name)),
    (
        "debt",
        "name describes bonds",
        lambda r: bool(BONDS.search(r.security_name)) and not COMMON_WORDS.search(r.security_name),
    ),
    (
        "spac",
        "name looks like a SPAC (blank-check company)",
        lambda r: bool(SPAC.search(r.security_name)),
    ),
]


@dataclass(frozen=True)
class SecFacts:
    sic_code: int | None
    files_ncsr: bool


SIC_BLANK_CHECK = 6770

SEC_RULES: list[tuple[str, str, Callable[[SecFacts], bool]]] = [
    ("spac", "SEC industry code 6770 (blank check)", lambda s: s.sic_code == SIC_BLANK_CHECK),
    ("closed_end_fund", "files N-CSR reports (registered fund)", lambda s: s.files_ncsr),
]


def classify(
    row: DirectoryRow,
    overrides: dict[str, tuple[str, str]] | None = None,
    sec: SecFacts | None = None,
) -> Classification:
    """overrides maps act_symbol -> (action 'include'|'exclude', reason); an override beats
    every rule. sec is what the sec job learned about the row's company, if anything."""
    if overrides and row.act_symbol in overrides:
        action, reason = overrides[row.act_symbol]
        if action == "include":
            return Classification(COMMON, None)
        return Classification("manual_exclude", f"override: {reason}")
    for kind, reason, test in RULES:
        if test(row):
            return Classification(kind, reason)
    if sec is not None:
        for kind, reason, sec_test in SEC_RULES:
            if sec_test(sec):
                return Classification(kind, reason)
    return Classification(COMMON, None)
