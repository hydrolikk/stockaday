"""Which SEC forms we keep, and the human-readable titles shown on the site (SPEC §2.2)."""

from __future__ import annotations

from datetime import date

BASE_FORMS = ("10-K", "10-Q", "8-K", "20-F", "6-K", "40-F")
FORMS = frozenset(BASE_FORMS) | {f"{f}/A" for f in BASE_FORMS}
ANNUAL_FORMS = ("10-K", "20-F", "40-F")
FOREIGN_ANNUAL_FORMS = ("20-F", "40-F")
# A new one of these means the XBRL facts (shares, EPS) have changed.
PERIODIC_FORMS = frozenset({"10-K", "10-Q", "20-F", "40-F"}) | {
    f"{f}/A" for f in ("10-K", "10-Q", "20-F", "40-F")
}
NCSR_FORMS = frozenset({"N-CSR", "N-CSRS", "N-CSR/A", "N-CSRS/A"})
EARNINGS_ITEM = "2.02"
EXHIBITS_ITEM = "9.01"

FORM_TITLES = {
    "10-K": "Annual report",
    "10-Q": "Quarterly report",
    "20-F": "Annual report (foreign issuer)",
    "40-F": "Annual report (Canadian issuer)",
    "6-K": "Report of a foreign issuer",
    "8-K": "Current report",
}
AMENDED_TITLES = {
    "10-K": "Amended annual report",
    "10-Q": "Amended quarterly report",
    "20-F": "Amended annual report (foreign issuer)",
    "40-F": "Amended annual report (Canadian issuer)",
    "6-K": "Amended report of a foreign issuer",
    "8-K": "Amended current report",
}

# Form 8-K item numbers (since 2004).
ITEM_NAMES = {
    "1.01": "Material agreement",
    "1.02": "Termination of a material agreement",
    "1.03": "Bankruptcy or receivership",
    "1.04": "Mine safety",
    "1.05": "Cybersecurity incident",
    "2.01": "Acquisition or disposal of assets",
    "2.02": "Earnings release",
    "2.03": "New financial obligation",
    "2.04": "Accelerated financial obligation",
    "2.05": "Exit or disposal costs",
    "2.06": "Material impairment",
    "3.01": "Delisting notice",
    "3.02": "Unregistered sale of shares",
    "3.03": "Change to shareholder rights",
    "4.01": "Change of auditor",
    "4.02": "Non-reliance on past financial statements",
    "5.01": "Change in control",
    "5.02": "Directors or officers change",
    "5.03": "Bylaws or articles amended",
    "5.04": "Benefit plan trading suspension",
    "5.05": "Code of ethics change",
    "5.06": "Shell company status change",
    "5.07": "Shareholder vote results",
    "5.08": "Shareholder director nominations",
    "6.01": "ABS informational material",
    "6.02": "ABS servicer or trustee change",
    "6.03": "ABS credit enhancement change",
    "6.04": "ABS distribution failure",
    "6.05": "ABS securities act updating",
    "7.01": "Regulation FD disclosure",
    "8.01": "Other events",
    "9.01": "Financial statements and exhibits",
}


def base_form(form: str) -> str:
    return form.removesuffix("/A")


def is_amendment(form: str) -> bool:
    return form.endswith("/A")


def _day(d: date) -> str:
    return f"{d.day} {d:%b %Y}"


def filing_title(form: str, items: list[str], report_date: date | None) -> str:
    """'8-K — Earnings release (Item 2.02)', '10-Q — Quarterly report for the period ended
    3 Oct 2026', '8-K — Directors or officers change (Item 5.02) + 1 more item'."""
    base = base_form(form)
    amended = is_amendment(form)
    if base == "8-K" and not amended:
        main = [i for i in items if i != EXHIBITS_ITEM]
        if main:
            first = EARNINGS_ITEM if EARNINGS_ITEM in main else main[0]
            title = f"{ITEM_NAMES.get(first, 'Item ' + first)} (Item {first})"
            rest = len(main) - 1
            if rest:
                title += f" + {rest} more item" + ("s" if rest > 1 else "")
            return f"{form} — {title}"
    titles = AMENDED_TITLES if amended else FORM_TITLES
    title = titles.get(base, form)
    if base in ("10-K", "10-Q", "20-F", "40-F") and report_date is not None:
        title += f" for the period ended {_day(report_date)}"
    return f"{form} — {title}"
