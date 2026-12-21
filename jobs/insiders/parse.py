"""Form 4 (SPEC §6.8): the open-market purchases and sales in one ownership document."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import date

KEPT_CODES = ("P", "S")  # open-market or private purchase, and sale


@dataclass(frozen=True)
class Trade:
    seq: int
    owner_name: str
    owner_role: str
    trade_date: date
    code: str
    shares: float
    price: float | None
    shares_after: float | None
    planned: bool
    after_exercise: bool


@dataclass(frozen=True)
class Form4:
    issuer_cik: int
    trades: list[Trade]


def _text(el: ET.Element | None, path: str) -> str:
    if el is None:
        return ""
    found = el.find(path)
    return (found.text or "").strip() if found is not None and found.text else ""


def _float(s: str) -> float | None:
    try:
        return float(s)
    except ValueError:
        return None


def _flag(s: str) -> bool:
    return s.lower() in ("1", "true")


def role(rel: ET.Element | None) -> str:
    """'Chief Executive Officer, Director', '10% owner', ... from reportingOwnerRelationship."""
    parts: list[str] = []
    if _flag(_text(rel, "isOfficer")):
        parts.append(_text(rel, "officerTitle") or "Officer")
    if _flag(_text(rel, "isDirector")):
        parts.append("Director")
    if _flag(_text(rel, "isTenPercentOwner")):
        parts.append("10% owner")
    if _flag(_text(rel, "isOther")):
        parts.append(_text(rel, "otherText") or "Other")
    return ", ".join(parts) or "Insider"


def parse_form4(xml: str) -> Form4:
    root = ET.fromstring(xml.strip())
    issuer = int(_text(root, "issuer/issuerCik") or 0)
    owners = root.findall("reportingOwner")
    names = [_text(o, "reportingOwnerId/rptOwnerName") for o in owners]
    name = names[0] if names else "Unknown"
    if len(names) > 1:
        name += f" and {len(names) - 1} other{'s' if len(names) > 2 else ''}"
    owner_role = role(owners[0].find("reportingOwnerRelationship")) if owners else "Insider"
    planned_doc = _flag(_text(root, "aff10b5One"))
    footnotes = {
        f.get("id", ""): (f.text or "").lower() for f in root.findall("footnotes/footnote")
    }
    rows = root.findall("nonDerivativeTable/nonDerivativeTransaction")
    # Executives often exercise options and sell the shares in the same report, in several
    # fills that need not match the exercise's share count.
    exercised = any(_text(r, "transactionCoding/transactionCode") in ("M", "X") for r in rows)
    trades: list[Trade] = []
    for seq, r in enumerate(rows):
        code = _text(r, "transactionCoding/transactionCode")
        if code not in KEPT_CODES:
            continue
        shares = _float(_text(r, "transactionAmounts/transactionShares/value"))
        day = _text(r, "transactionDate/value")
        if not shares or shares <= 0 or not day:
            continue
        price = _float(_text(r, "transactionAmounts/transactionPricePerShare/value"))
        notes = " ".join(footnotes.get(f.get("id", ""), "") for f in r.iter("footnoteId"))
        trades.append(
            Trade(
                seq=seq,
                owner_name=name,
                owner_role=owner_role,
                trade_date=date.fromisoformat(day[:10]),
                code=code,
                shares=shares,
                price=price if price and price > 0 else None,
                shares_after=_float(
                    _text(r, "postTransactionAmounts/sharesOwnedFollowingTransaction/value")
                ),
                planned=planned_doc or "10b5-1" in notes,
                after_exercise=code == "S" and exercised,
            )
        )
    return Form4(issuer_cik=issuer, trades=trades)
