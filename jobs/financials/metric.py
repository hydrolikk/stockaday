"""Metric 6 of the analytics section: financial ratios per stock (SPEC §6.4).

Turns a company's financial_statements rows into the card the website shows: periods newest
first (Latest TTM, then FY0 back to FY−3), every ratio per period with its status, the DuPont
and leverage series, and the FY0 values the sector medians are computed from.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from jobs.analytics.metrics import percentile_rank
from jobs.financials import ratios as rt
from jobs.stats.fundamentals import split_factor

STALE_AFTER_DAYS = 456  # latest 10-K filed more than 15 months before the latest session
MIN_SECTOR_PEERS = 5


@dataclass(frozen=True)
class StatementRow:
    kind: str  # 'FY' | 'TTM'
    end: date
    fiscal_year: int
    filed: date | None
    items: dict[str, float]
    sources: dict[str, Any]


@dataclass
class RatiosCard:
    metrics: dict[str, Any]
    series: dict[str, Any]
    fy0: dict[str, float] = field(default_factory=dict)  # ok FY0 values, for sector medians


def _num(x: float | None, digits: int = 6) -> float | None:
    if x is None or not math.isfinite(x):
        return None
    return float(f"{x:.{digits}g}")


def _value(v: rt.Value) -> list[Any]:
    return [_num(v.value), v.status, v.reason]


def _shares(row: StatementRow, splits: Sequence[tuple[date, float]], latest: date) -> float | None:
    count = row.items.get("shares")
    src = row.sources.get("shares") or {}
    if count is None or not src.get("as_of"):
        return None
    return count * split_factor(splits, date.fromisoformat(src["as_of"]), latest)


def card(
    rows: Iterable[StatementRow],
    *,
    foreign: bool,
    multi_class: bool,
    splits: Sequence[tuple[date, float]],
    last_close: float | None,
    latest_session: date,
) -> RatiosCard:
    if foreign:
        return RatiosCard({"status": "foreign"}, {})
    rows = list(rows)
    fy = sorted((r for r in rows if r.kind == "FY"), key=lambda r: r.end, reverse=True)
    if not fy:
        return RatiosCard({"status": "none"}, {})
    ttm = [r for r in rows if r.kind == "TTM"]
    periods = ttm[:1] + fy
    latest_filed = fy[0].filed
    stale = latest_filed is None or latest_session - latest_filed > timedelta(days=STALE_AFTER_DAYS)

    values: dict[str, list[list[Any]]] = defaultdict(list)
    fy0: dict[str, float] = {}
    for n, row in enumerate(periods):
        ctx = rt.Context(
            shares=_shares(row, splits, latest_session),
            multi_class=multi_class or bool((row.sources.get("shares") or {}).get("multi_class")),
            price=last_close if n == 0 else None,
        )
        computed = rt.compute(row.items, ctx)
        for rid, v in computed.items():
            values[rid].append(_value(v))
            if row is fy[0] and v.status == "ok" and v.value is not None:
                fy0[rid] = v.value

    dupont = []
    lev = []
    for row in reversed(fy):  # oldest first, for the charts
        d = rt.dupont(row.items)
        dupont.append(
            [
                row.end.isoformat(),
                row.fiscal_year,
                *(_value(x) for x in (d.net_margin, d.asset_turnover, d.financial_leverage, d.roe)),
            ]
        )
        lv = rt.leverage(row.items)
        lev.append(
            [
                row.end.isoformat(),
                row.fiscal_year,
                _value(lv.roe),
                _value(lv.return_without_debt),
                _num(lv.tax_rate, 4),
                lv.statutory,
            ]
        )

    notes = sorted(
        {
            f"{item}: {src['note']}"
            for row in periods
            for item, src in row.sources.items()
            if isinstance(src, dict) and src.get("note")
        }
    )
    metrics = {
        "status": "ok",
        "stale": stale,
        "latest_annual_filed": latest_filed.isoformat() if latest_filed else None,
        "periods": [
            {"kind": r.kind, "end": r.end.isoformat(), "fiscal_year": r.fiscal_year}
            for r in periods
        ],
        "values": dict(values),
        "notes": notes,
    }
    return RatiosCard(metrics, {"dupont": dupont, "leverage": lev}, fy0)


def sector_medians(
    cards: Mapping[int, tuple[str | None, int | None, RatiosCard]],
) -> dict[int, dict[str, list[Any]]]:
    """Per stock: ratio -> [sector median, peers, percentile] over the sector's companies'
    FY0 values (one per CIK), at least MIN_SECTOR_PEERS of them; else [None, n, None]."""
    by_sector: dict[str, dict[int, dict[str, float]]] = defaultdict(dict)
    for _sid, (sector, cik, c) in cards.items():
        if sector and cik is not None and c.fy0:
            by_sector[sector].setdefault(cik, c.fy0)
    out: dict[int, dict[str, list[Any]]] = {}
    for sid, (sector, cik, c) in cards.items():
        if c.metrics.get("status") != "ok" or not sector:
            continue
        companies = by_sector.get(sector, {})
        mine: dict[str, list[Any]] = {}
        for rid in rt.RATIOS:
            vals = [v[rid] for v in companies.values() if rid in v]
            if len(vals) < MIN_SECTOR_PEERS:
                mine[rid] = [None, len(vals), None]
                continue
            vals.sort()
            k = len(vals)
            median = vals[k // 2] if k % 2 else (vals[k // 2 - 1] + vals[k // 2]) / 2
            pct = None
            own = c.fy0.get(rid)
            if own is not None:
                others = [v[rid] for ck, v in companies.items() if ck != cik and rid in v]
                pct, _ = percentile_rank(own, others)
            mine[rid] = [_num(median), k, _num(pct, 3) if pct is not None else None]
        out[sid] = mine
    return out
