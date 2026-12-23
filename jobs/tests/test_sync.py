"""Integration tests for the universe sync, against a real Postgres (see conftest)."""

from dataclasses import replace
from datetime import date
from typing import Any

import psycopg
import pytest

from jobs.universe.directory import DirectoryRow, parse, parse_nasdaq
from jobs.universe.sync import TooManyRemovals, sync

DAY1, DAY2 = date(2026, 12, 14), date(2026, 12, 15)
CIKS = {"KO": 21344, "BRK-A": 1067983, "BRK-B": 1067983, "AA": 1675149, "A": 1090872}


def row(symbol: str, name: str | None = None) -> DirectoryRow:
    return DirectoryRow(symbol, name or f"{symbol} Inc. Common Stock", "N", symbol, False, False)


def actives(conn: psycopg.Connection[Any]) -> set[str]:
    return {r[0] for r in conn.execute("SELECT ticker FROM securities WHERE is_active")}


def changes(conn: psycopg.Connection[Any]) -> list[tuple[str, str]]:
    return [
        (r[0], r[1])
        for r in conn.execute(
            "SELECT change_type, act_symbol FROM directory_changes ORDER BY change_id"
        )
    ]


def test_initial_load_from_sample(conn: psycopg.Connection[Any], sample_text: str) -> None:
    nyse = parse(sample_text, min_rows=1).nyse()
    result, classes = sync(conn, nyse, DAY1, CIKS)
    assert result.initial_load
    assert result.kept["NYSE"] == sum(c.included for c in classes.values()) == len(actives(conn))
    assert result.first_load == ["NYSE"]
    assert {"KO", "BRK.A", "BRK.B", "PBR.A"} <= actives(conn)
    assert "BAC$K" not in actives(conn)
    assert changes(conn) == []  # no change log on the very first load
    n = conn.execute("SELECT count(*) FROM directory_current").fetchone()
    assert n is not None and n[0] == len(nyse)  # excluded rows are kept in the snapshot too
    hist = conn.execute("SELECT count(*) FROM ticker_history WHERE valid_to IS NULL").fetchone()
    assert hist is not None and hist[0] == result.kept["NYSE"]


def test_new_listing_and_delisting(conn: psycopg.Connection[Any]) -> None:
    base = [row(s) for s in ["KO", "AA", "A", "XOM", "CVX", "T", "GE", "F", "C", "MMM", "IBM"]]
    sync(conn, base, DAY1, CIKS)
    day2 = [r for r in base if r.act_symbol != "AA"] + [row("NEWCO")]
    result, _ = sync(conn, day2, DAY2, CIKS)

    assert result.listed == ["NEWCO"] and result.delisted == ["AA"]
    assert changes(conn) == [("added", "NEWCO"), ("removed", "AA")]
    aa = conn.execute(
        "SELECT is_active, delisted_on, cik FROM securities WHERE ticker = 'AA'"
    ).fetchone()
    assert aa == (False, DAY2, 1675149)  # kept, marked inactive, history intact
    closed = conn.execute(
        "SELECT valid_to FROM ticker_history h JOIN securities s USING (security_id)"
        " WHERE s.ticker = 'AA'"
    ).fetchone()
    assert closed == (DAY2,)


def test_rename_keeps_the_same_security(conn: psycopg.Connection[Any]) -> None:
    sync(
        conn,
        [row("KO"), row("FB", "Meta Platforms Inc. Common Stock")],
        DAY1,
        {"KO": 21344, "FB": 1326801},
    )
    sid = conn.execute("SELECT security_id FROM securities WHERE ticker = 'FB'").fetchone()
    result, _ = sync(
        conn,
        [row("KO"), row("META", "Meta Platforms Inc. Common Stock")],
        DAY2,
        {"KO": 21344, "META": 1326801},
    )
    assert result.renamed == [("FB", "META")] and not result.delisted and not result.listed
    assert (
        conn.execute("SELECT security_id FROM securities WHERE ticker = 'META'").fetchone() == sid
    )
    hist = conn.execute(
        "SELECT ticker, valid_from, valid_to FROM ticker_history"
        " WHERE security_id = %s ORDER BY valid_from",
        sid,
    ).fetchall()
    assert hist == [("FB", DAY1, DAY2), ("META", DAY2, None)]
    assert ("renamed", "META") in changes(conn)


def test_refuses_mass_delisting(conn: psycopg.Connection[Any]) -> None:
    base = [row(f"S{i:03d}") for i in range(300)]
    sync(conn, base, DAY1, {})
    with pytest.raises(TooManyRemovals):
        sync(conn, base[:200], DAY2, {})
    assert len(actives(conn)) == 300  # nothing was applied
    result, _ = sync(conn, base[:200], DAY2, {}, force=True)
    assert len(result.delisted) == 100


def test_relisting_reactivates_same_company(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row(s) for s in ["KO", "AA", "A"]], DAY1, CIKS)
    sync(conn, [row(s) for s in ["KO", "A"]], DAY2, CIKS)
    result, _ = sync(conn, [row(s) for s in ["KO", "A", "AA"]], date(2026, 12, 16), CIKS)
    assert result.relisted == ["AA"]
    n = conn.execute("SELECT count(*) FROM securities WHERE ticker = 'AA'").fetchone()
    assert n == (1,)


def test_reused_ticker_by_another_company_is_a_new_security(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row(s) for s in ["KO", "AA", "A"]], DAY1, CIKS)
    sync(conn, [row(s) for s in ["KO", "A"]], DAY2, CIKS)
    sync(conn, [row(s) for s in ["KO", "A", "AA"]], date(2026, 12, 16), {**CIKS, "AA": 999})
    rows = conn.execute(
        "SELECT cik, is_active FROM securities WHERE ticker = 'AA' ORDER BY security_id"
    ).fetchall()
    assert rows == [(1675149, False), (999, True)]


def test_name_change_and_reclassification_are_logged(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO"), row("XYZ", "XYZ Acquisition Corp Class A Ordinary Shares")], DAY1, CIKS)
    assert actives(conn) == {"KO"}
    sync(
        conn,
        [row("KO", "Coca-Cola Co Common Stock"), row("XYZ", "XYZ Holdings Common Stock")],
        DAY2,
        CIKS,
    )
    kinds = changes(conn)
    assert ("name_changed", "KO") in kinds and ("reclassified", "XYZ") in kinds
    assert actives(conn) == {"KO", "XYZ"}  # SPAC merged: now an operating company
    name = conn.execute("SELECT name FROM securities WHERE ticker = 'KO'").fetchone()
    assert name == ("Coca-Cola Co Common Stock",)


def test_multi_class_flag(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("BRK.A"), row("BRK.B"), row("KO")], DAY1, CIKS)
    flags = dict(conn.execute("SELECT ticker, is_multi_class FROM securities").fetchall())
    assert flags == {"BRK.A": True, "BRK.B": True, "KO": False}


def test_overrides_apply(conn: psycopg.Connection[Any]) -> None:
    conn.execute("INSERT INTO universe_overrides VALUES ('KO', 'exclude', 'test')")
    conn.commit()
    result, classes = sync(conn, [row("KO"), row("AA")], DAY1, CIKS)
    assert actives(conn) == {"AA"} and classes["KO"].kind == "manual_exclude"


def test_without_sec_map_existing_ciks_are_kept(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO")], DAY1, CIKS)
    result, _ = sync(conn, [row("KO")], DAY2, None)
    assert conn.execute("SELECT cik FROM securities").fetchone() == (21344,)
    assert result.cik_mapped == 1


def test_whole_day_is_atomic(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO")], DAY1, CIKS)
    bad = [row("KO"), replace(row("AA"), act_symbol="AA")]
    conn.execute("ALTER TABLE securities ADD CONSTRAINT no_aa CHECK (ticker <> 'AA')")
    conn.commit()
    try:
        with pytest.raises(psycopg.errors.CheckViolation):
            sync(conn, bad, DAY2, CIKS)
        assert changes(conn) == []  # the 'added' log entry was rolled back too
        snap = conn.execute("SELECT seen_on FROM directory_current").fetchall()
        assert snap == [(DAY1,)]
    finally:
        conn.execute("ALTER TABLE securities DROP CONSTRAINT no_aa")
        conn.commit()


# --- Nasdaq ----------------------------------------------------------------------------------


def nq(symbol: str, name: str | None = None, tier: str = "Q") -> DirectoryRow:
    name = name or f"{symbol} Inc. - Common Stock"
    return DirectoryRow(symbol, name, "Q", symbol, False, False, tier)


def exchanges(conn: psycopg.Connection[Any]) -> dict[str, str]:
    return dict(conn.execute("SELECT ticker, exchange FROM securities WHERE is_active").fetchall())


def test_nasdaq_joins_the_nyse(
    conn: psycopg.Connection[Any], sample_text: str, nasdaq_text: str
) -> None:
    nyse = parse(sample_text, min_rows=1).nyse()
    sync(conn, nyse, DAY1, CIKS)
    before = actives(conn)
    result, classes = sync(conn, nyse + parse_nasdaq(nasdaq_text, min_rows=1).rows, DAY2, CIKS)
    assert result.first_load == ["Nasdaq"] and not result.initial_load
    assert not result.delisted and result.waiting == 0
    added = actives(conn) - before
    assert {"AAPL", "GOOG", "IEP", "ASML"} <= added and len(added) == result.kept["Nasdaq"]
    assert not {"CXII", "CXIIU", "WAFDP", "ARCC"} & added
    assert exchanges(conn)["AAPL"] == "Nasdaq" and exchanges(conn)["KO"] == "NYSE"
    assert changes(conn) == []  # an exchange's first day is not thousands of new listings
    n = conn.execute("SELECT count(*) FROM directory_current WHERE exchange = 'Nasdaq'").fetchone()
    assert n == (result.rows["Nasdaq"],)
    # From the second day on, changes are logged as for the NYSE.
    later = [r for r in parse_nasdaq(nasdaq_text, min_rows=1).rows if r.act_symbol != "LULU"]
    result, _ = sync(conn, [*nyse, *later, nq("NEWCO")], date(2026, 12, 16), CIKS)
    assert result.listed == ["NEWCO"] and result.delisted == ["LULU"]
    assert changes(conn) == [("added", "NEWCO"), ("removed", "LULU")]


def test_a_new_exchange_arrives_over_a_few_nights(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO")], DAY1, CIKS)
    small = [nq(f"S{i}", tier="S") for i in range(3)]
    big = [nq(f"Z{i}") for i in range(3)]
    directory = [row("KO"), row("NYNEW"), *small, *big]
    seen = []
    for i in range(4):
        result, _ = sync(conn, directory, date(2026, 12, 15 + i), CIKS, max_new=3)
        assert not result.delisted
        seen.append((sorted(result.listed), result.waiting))
    # The NYSE's own new listing first, then Global Select before the Capital Market.
    assert seen == [
        (["NYNEW", "Z0", "Z1"], 4),
        (["S0", "S1", "Z2"], 1),
        (["S2"], 0),
        ([], 0),
    ]


def test_a_stock_that_moves_to_nasdaq_stays_the_same_stock(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO"), row("AA"), nq("AAPL")], DAY1, CIKS)
    sid = conn.execute("SELECT security_id FROM securities WHERE ticker = 'AA'").fetchone()
    result, _ = sync(conn, [row("KO"), nq("AA"), nq("AAPL")], DAY2, CIKS)
    assert result.moved == ["AA"] and not result.listed and not result.delisted
    assert conn.execute(
        "SELECT security_id, exchange, is_active, name FROM securities WHERE ticker = 'AA'"
    ).fetchall() == [(*(sid or ()), "Nasdaq", True, "AA Inc. - Common Stock")]
    assert ("moved", "AA") in changes(conn)


def test_a_move_with_a_new_ticker_is_a_rename(conn: psycopg.Connection[Any]) -> None:
    sync(conn, [row("KO"), row("FB"), nq("AAPL")], DAY1, {"FB": 1326801})
    ciks = {"META": 1326801}
    result, _ = sync(conn, [row("KO"), nq("META"), nq("AAPL")], DAY2, ciks)
    assert result.renamed == [("FB", "META")]
    assert exchanges(conn)["META"] == "Nasdaq"
