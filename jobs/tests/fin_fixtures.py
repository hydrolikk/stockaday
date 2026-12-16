"""Recorded SEC data for the financial-ratio tests (SPEC §6.4, M9).

Each fixtures/sec/financials_<name>.json holds a companyfacts payload trimmed to our tags and
to periods since mid-2020, and the company's 10-K/10-Q list (form, report date, accession
number, filing date) from its submissions file.
"""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from jobs.financials import statements as st
from jobs.sec.parse import parse_companyfacts
from jobs.tests.conftest import FIXTURES


def raw(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((FIXTURES / "sec" / f"financials_{name}.json").read_text())
    return data


def facts(name: str) -> list[st.Fact]:
    return [
        st.Fact(
            f.concept, f.tag, f.period_start, f.period_end, f.value, f.form, f.filed, f.accession_no
        )  # fmt: skip
        for f in parse_companyfacts(raw(name)["companyfacts"])
    ]


def reports(name: str) -> list[st.Report]:
    return [
        st.Report(form, date.fromisoformat(rd), accn, date.fromisoformat(filed))
        for form, rd, accn, filed in raw(name)["reports"]
    ]


def statements(name: str) -> list[st.Statement]:
    return st.build(facts(name), reports(name))
