"""Form 4 parsing (SPEC §6.8)."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from jobs.insiders.parse import parse_form4

FIXTURES = Path(__file__).parent / "fixtures" / "form4"


def test_a_sale_of_exercised_options() -> None:
    f = parse_form4((FIXTURES / "ko_exercise_and_sale.xml").read_text())
    assert f.issuer_cik == 21344
    assert len(f.trades) == 1  # the option exercise (M) is not kept
    t = f.trades[0]
    assert (t.code, t.shares, t.price) == ("S", 57581.0, 99.4049)
    assert t.trade_date == date(2026, 11, 17)
    assert (t.owner_name, t.owner_role) == ("ARROYO MANUEL", "Executive Vice President")
    assert t.after_exercise and not t.planned
    assert t.shares_after == 99514.0 and t.seq == 1


def test_a_joint_purchase_and_a_planned_sale() -> None:
    f = parse_form4((FIXTURES / "synthetic_purchase_two_owners.xml").read_text())
    assert f.issuer_cik == 99999
    assert [t.code for t in f.trades] == ["P", "S"]  # the gift (G) is left out
    buy, sell = f.trades
    assert buy.owner_name == "DOE JANE and 1 other"
    assert buy.owner_role == "Chief Executive Officer, Director"
    assert (buy.shares, buy.price, buy.planned, buy.after_exercise) == (10000, 12.5, False, False)
    assert sell.planned and sell.trade_date == date(2026, 11, 4)
    assert sell.seq == 2
