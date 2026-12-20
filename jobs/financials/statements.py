"""Statement items per fiscal year and for the trailing twelve months (SPEC §6.4). Pure.

Input: one company's stored facts (every tag of jobs.financials.concepts) and its 10-K/10-Q
filings. Output: up to 4 fiscal-year statements and one TTM statement, each a dict of items
with the source of every value, so a reader can check it against the filing.

Rules (SPEC §6.4):
- Fiscal years are the report dates of the 4 most recent original 10-Ks.
- Flow items: facts lasting 350-380 days ending within 3 days of the year end. Balance items:
  instant facts dated within 3 days of the period end.
- Per period, the first tag of a concept that has a value wins; among its facts, the most
  recently filed (restatements win).
- TTM: flows are the sum of the 4 most recent quarters ending at the latest 10-Q's period end,
  derived as for TTM EPS (jobs.stats.fundamentals); balances at that 10-Q's period end.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import partial
from typing import Any

from jobs.financials.concepts import CONCEPTS, FLAGGED_TAGS, TAXONOMY
from jobs.stats.fundamentals import TTM_GAP_DAYS, YEAR_DAYS, derive_quarters

FISCAL_YEARS = 4
END_TOLERANCE_DAYS = 3
PRIOR_YEAR_DAYS = (350, 380)  # the balance sheet a year before a period end
ANNUAL_FORM = "10-K"
QUARTERLY_FORM = "10-Q"


@dataclass(frozen=True)
class Fact:
    concept: str
    tag: str  # 'us-gaap:Revenues'
    start: date | None
    end: date
    value: float
    form: str
    filed: date
    accession_no: str


@dataclass(frozen=True)
class Report:
    form: str  # '10-K' | '10-Q' (originals only)
    report_date: date
    accession_no: str
    filed: date


@dataclass
class Item:
    value: float
    source: dict[str, Any]


@dataclass
class Statement:
    kind: str  # 'FY' | 'TTM'
    start: date | None
    end: date
    fiscal_year: int
    filed: date
    accession_no: str
    items: dict[str, Item] = field(default_factory=dict)
    notes: dict[str, Any] = field(default_factory=dict)  # sources of items with no value

    def values(self) -> dict[str, float]:
        return {k: it.value for k, it in self.items.items()}

    def sources(self) -> dict[str, Any]:
        return {k: it.source for k, it in self.items.items()} | self.notes


def _short(tag: str) -> str:
    return tag.split(":", 1)[1] if ":" in tag else tag


def _near(a: date, b: date, days: int = END_TOLERANCE_DAYS) -> bool:
    return abs((a - b).days) <= days


def _newest(facts: Iterable[Fact]) -> Fact | None:
    return max(facts, key=lambda f: (f.filed, f.accession_no), default=None)


class Facts:
    """One company's facts, indexed by concept and tag, with the per-period lookups."""

    def __init__(self, facts: Iterable[Fact]) -> None:
        self.by_tag: dict[str, dict[str, list[Fact]]] = defaultdict(lambda: defaultdict(list))
        self.shares: list[Fact] = []
        for f in facts:
            if f.concept == "shares_outstanding":
                self.shares.append(f)
            elif f.concept in CONCEPTS:
                self.by_tag[f.concept][_short(f.tag)].append(f)

    def _tags(self, concept: str, only: str | None = None) -> list[tuple[str, list[Fact]]]:
        known = self.by_tag.get(concept, {})
        return [(t, known[t]) for t in CONCEPTS[concept][1] if t in known and only in (None, t)]

    def _item(self, f: Fact, tag: str, **extra: Any) -> Item:
        src: dict[str, Any] = {
            "tag": f"{TAXONOMY}:{tag}",
            "accession_no": f.accession_no,
            "filed": f.filed.isoformat(),
        }
        if tag in FLAGGED_TAGS:
            src["note"] = FLAGGED_TAGS[tag]
        src.update(extra)
        return Item(f.value, src)

    def annual(self, concept: str, end: date) -> tuple[Item, date | None] | None:
        """A flow lasting about a year that ends at `end`, and its start."""
        for tag, rows in self._tags(concept):
            f = _newest(
                r
                for r in rows
                if r.start is not None
                and _near(r.end, end)
                and YEAR_DAYS[0] <= (r.end - r.start).days <= YEAR_DAYS[1]
            )
            if f is not None:
                return self._item(f, tag), f.start
        return None

    def balance(
        self, concept: str, end: date, days: int = END_TOLERANCE_DAYS, only: str | None = None
    ) -> Item | None:
        for tag, rows in self._tags(concept, only):
            f = _newest(r for r in rows if r.start is None and _near(r.end, end, days))
            if f is not None:
                return self._item(f, tag)
        return None

    def balance_year_before(self, concept: str, end: date, only: str | None = None) -> Item | None:
        """The balance about a year before `end` (the opening balance of that year)."""
        lo, hi = end - timedelta(days=PRIOR_YEAR_DAYS[1]), end - timedelta(days=PRIOR_YEAR_DAYS[0])
        target = end - timedelta(days=365)
        for tag, rows in self._tags(concept, only):
            near = [r for r in rows if r.start is None and lo <= r.end <= hi]
            if near:
                closest = min(abs((r.end - target).days) for r in near)
                f = _newest(r for r in near if abs((r.end - target).days) == closest)
                assert f is not None
                return self._item(f, tag)
        return None

    def ttm(self, concept: str, end: date) -> Item | None:
        """Sum of the 4 consecutive quarters ending at `end`, reported or derived.

        Periods are pooled across the concept's tags, each period taking the first tag that
        reports it: companies often tag the 10-K and the 10-Qs differently (ProfitLoss in the
        annual report, NetIncomeLoss in the quarters), and Q4 = FY − Q1 − Q2 − Q3 needs both.
        """
        periods: dict[tuple[date, date], tuple[str, Fact]] = {}
        for tag, rows in self._tags(concept):
            mine: dict[tuple[date, date], Fact] = {}
            for r in rows:
                if r.start is None:
                    continue
                k = (r.start, r.end)
                if k not in mine or (r.filed, r.accession_no) > (
                    mine[k].filed,
                    mine[k].accession_no,
                ):
                    mine[k] = r
            for k, f in mine.items():
                periods.setdefault(k, (tag, f))
        if not periods:
            return None
        quarters = derive_quarters({k: f.value for k, (_, f) in periods.items()})
        recent = sorted(
            (q for q in quarters.values() if q.end <= end + timedelta(days=3)),
            key=lambda q: q.end,
            reverse=True,
        )[:4]
        if len(recent) < 4 or not _near(recent[0].end, end):
            return None
        ends = [q.end for q in reversed(recent)]
        if not all(
            TTM_GAP_DAYS[0] <= (b - a).days <= TTM_GAP_DAYS[1]
            for a, b in zip(ends, ends[1:], strict=False)
        ):
            return None
        lo = recent[-1].start - timedelta(days=380)
        used = sorted(
            {t for (s, e), (t, _) in periods.items() if s >= lo and e <= end + timedelta(days=3)},
            key=CONCEPTS[concept][1].index,
        )
        src: dict[str, Any] = {
            "tag": f"{TAXONOMY}:{used[0]}" if len(used) == 1 else [f"{TAXONOMY}:{t}" for t in used],
            "ttm": [q.end.isoformat() for q in reversed(recent)],
            "derived_quarters": sum(1 for q in recent if q.derived),
        }
        notes = [FLAGGED_TAGS[t] for t in used if t in FLAGGED_TAGS]
        if notes:
            src["note"] = notes[0]
        return Item(sum(q.value for q in recent), src)

    def cover_shares(self, accession_no: str) -> tuple[float, date] | None | str:
        """Shares outstanding from a report's cover page: (count, as-of date), None if not
        reported, or 'multi_class' when it gives one count per share class."""
        rows = [f for f in self.shares if f.accession_no == accession_no and f.value > 0]
        if not rows:
            return None
        as_of = max(f.end for f in rows)
        values = {f.value for f in rows if f.end == as_of}
        if len(values) > 1:
            return "multi_class"
        return values.pop(), as_of


def _derived(value: float, formula: str, *parts: Item, note: str | None = None) -> Item:
    src: dict[str, Any] = {"derived": formula, "parts": [p.source for p in parts]}
    if note:
        src["note"] = note
    return Item(value, src)


def build_items(
    flow: Callable[[str], Item | None],
    bal: Callable[[str], Item | None],
    bal_year_before: Callable[[str], Item | None],
) -> dict[str, Item]:
    """The statement items of one period, from its flow and balance lookups (SPEC §6.4)."""
    items: dict[str, Item] = {}

    def put(name: str, item: Item | None) -> Item | None:
        if item is not None:
            items[name] = item
        return item

    revenue = put("revenue", flow("revenue"))
    cost = put("cost_of_revenue", flow("cost_of_revenue"))
    gross = flow("gross_profit")
    if gross is None and revenue is not None and cost is not None:
        gross = _derived(revenue.value - cost.value, "revenue − cost_of_revenue", revenue, cost)
    put("gross_profit", gross)
    operating = flow("operating_income")
    if operating is None and revenue is not None:
        costs = flow("costs_and_expenses")
        if costs is not None:
            operating = _derived(
                revenue.value - costs.value,
                "revenue − CostsAndExpenses",
                revenue,
                costs,
                note="revenue minus total costs and expenses",
            )
    put("operating_income", operating)

    dna = flow("d_and_a")
    if dna is None:
        dep, amort = flow("depreciation"), flow("amortization_intangibles")
        if dep is not None and amort is not None:
            dna = _derived(
                dep.value + amort.value, "Depreciation + AmortizationOfIntangibleAssets", dep, amort
            )
    put("d_and_a", dna)

    interest = flow("interest_expense")
    if interest is None:
        net = flow("interest_net_nonoperating")
        if net is not None and net.value < 0:
            interest = _derived(
                -net.value,
                "− InterestIncomeExpenseNonoperatingNet",
                net,
                note="net of interest income",
            )
    put("interest_expense", interest)

    pretax = flow("pretax_income")
    if pretax is None:
        dom, fgn = flow("pretax_domestic"), flow("pretax_foreign")
        if dom is not None and fgn is not None:
            pretax = _derived(dom.value + fgn.value, "domestic + foreign pretax income", dom, fgn)
    put("pretax_income", pretax)
    for name in ("income_tax", "net_income", "cfo", "sga", "capex"):
        put(name, flow(name))

    for name in (
        "total_assets",
        "current_assets",
        "cash",
        "receivables",
        "inventory",
        "current_liabilities",
        "accounts_payable",
        "retained_earnings",
        "ppe_net",
    ):
        put(name, bal(name))
    sti = bal("short_term_investments")
    if sti is None and "current_assets" in items:
        sti = Item(0.0, {"derived": "none reported", "parts": []})
    put("short_term_investments", sti)
    put("inventory_start", bal_year_before("inventory"))

    equity = bal("equity")
    with_nci = bal("equity_with_nci")
    if equity is None and with_nci is not None:
        equity = Item(with_nci.value, dict(with_nci.source, note="includes minority interests"))
    put("equity", equity)

    total_liab = bal("total_liabilities")
    if total_liab is None:
        le, eq = bal("liabilities_and_equity"), with_nci or equity
        if le is not None and eq is not None:
            total_liab = _derived(
                le.value - eq.value, "LiabilitiesAndStockholdersEquity − equity", le, eq
            )
    put("total_liabilities", total_liab)

    lt_liab = bal("long_term_liabilities")
    cl = items.get("current_liabilities")
    if lt_liab is None and total_liab is not None and cl is not None:
        lt_liab = _derived(
            total_liab.value - cl.value, "total_liabilities − current_liabilities", total_liab, cl
        )
    put("long_term_liabilities", lt_liab)

    st_debt = bal("debt_current")
    if st_debt is None:
        parts = [
            p
            for p in (
                bal("long_term_debt_current"),
                bal("short_term_borrowings"),
                bal("commercial_paper"),
            )
            if p is not None
        ]
        if parts:
            st_debt = _derived(
                sum(p.value for p in parts),
                "current long-term debt + short-term borrowings + commercial paper",
                *parts,
            )
    put("short_term_debt", st_debt)

    lt_debt = bal("long_term_debt_noncurrent")
    if lt_debt is None:
        total_debt, current = bal("long_term_debt_total"), bal("long_term_debt_current")
        if total_debt is not None and current is not None:
            lt_debt = _derived(
                total_debt.value - current.value,
                "LongTermDebt − LongTermDebtCurrent",
                total_debt,
                current,
            )
        elif total_debt is not None:
            lt_debt = Item(
                total_debt.value, dict(total_debt.source, note="may include the current portion")
            )
    put("long_term_debt", lt_debt)

    if st_debt is not None or lt_debt is not None:
        parts = [p for p in (st_debt, lt_debt) if p is not None]
        put(
            "debt",
            _derived(sum(p.value for p in parts), "short_term_debt + long_term_debt", *parts),
        )
    return items


def _add_shares(st: Statement, facts: Facts) -> None:
    found = facts.cover_shares(st.accession_no)
    if found == "multi_class":
        st.notes["shares"] = {"multi_class": True}
    elif isinstance(found, tuple):
        st.items["shares"] = Item(
            found[0],
            {
                "tag": "dei:EntityCommonStockSharesOutstanding",
                "accession_no": st.accession_no,
                "as_of": found[1].isoformat(),
            },
        )


def _annual_statement(
    fx: Facts, rep: Report, balance_tags: dict[str, str] | None = None
) -> Statement | None:
    """`balance_tags`, if given, records the tag each balance-sheet concept was read from."""
    end = rep.report_date
    starts: list[date] = []

    def bal(concept: str) -> Item | None:
        item = fx.balance(concept, end)
        if item is not None and balance_tags is not None:
            balance_tags[concept] = _short(item.source["tag"])
        return item

    def flow(concept: str) -> Item | None:
        found = fx.annual(concept, end)
        if found is None:
            return None
        if found[1] is not None and concept in ("revenue", "net_income"):
            starts.append(found[1])
        return found[0]

    items = build_items(flow, bal, partial(fx.balance_year_before, end=end))
    if not items:
        return None  # no us-gaap statements for that year (an IFRS filer, say)
    st = Statement(
        "FY", min(starts) if starts else None, end, end.year, rep.filed, rep.accession_no, items
    )
    _add_shares(st, fx)
    return st


def _ttm_statement(fx: Facts, rep: Report, balance_tags: dict[str, str]) -> Statement | None:
    """Balance-sheet items keep the tag of the latest 10-K: 10-Qs often show a combined line
    where the 10-K had a detailed one (accounts payable and accrued expenses, say), and mixing
    the two would make the columns disagree. Not reported under that tag: missing."""
    end = rep.report_date

    def bal(concept: str) -> Item | None:
        return fx.balance(concept, end, only=balance_tags.get(concept))

    def bal_before(concept: str) -> Item | None:
        return fx.balance_year_before(concept, end, only=balance_tags.get(concept))

    items = build_items(partial(fx.ttm, end=end), bal, bal_before)
    if not items:
        return None
    st = Statement(
        "TTM", end - timedelta(days=364), end, end.year, rep.filed, rep.accession_no, items
    )
    _add_shares(st, fx)
    return st


def build(facts: Sequence[Fact], reports: Sequence[Report]) -> list[Statement]:
    """FY statements (newest first, up to 4), then the TTM one if a 10-Q followed the 10-K."""
    fx = Facts(facts)
    annual: dict[date, Report] = {}
    for r in sorted(reports, key=lambda r: (r.filed, r.accession_no)):
        if r.form == ANNUAL_FORM:
            annual[r.report_date] = r  # a refiled report for the same year: the newest wins
    out: list[Statement] = []
    fy0_tags: dict[str, str] = {}
    for end in sorted(annual, reverse=True):
        if len(out) == FISCAL_YEARS:
            break
        st = _annual_statement(fx, annual[end], None if out else fy0_tags)
        if st is not None:
            out.append(st)
    if out:
        later = [r for r in reports if r.form == QUARTERLY_FORM and r.report_date > out[0].end]
        latest = max(later, key=lambda r: (r.report_date, r.filed), default=None)
        if latest is not None:
            st = _ttm_statement(fx, latest, fy0_tags)
            if st is not None:
                out.append(st)
    return out
