"""The statement items behind the financial ratios, as stored by `jobs.sec` (SPEC §6.4).

Each raw concept lists its XBRL tags (all us-gaap, in USD) in order of preference. `jobs.sec`
stores every tag; `jobs.financials` picks, per period, the first tag that has a value, and
combines raw concepts into the statement items (gross profit = revenue − cost of revenue when
no GrossProfit is tagged, interest-bearing debt from its parts, and so on).
"""

from __future__ import annotations

from typing import Literal

Kind = Literal["flow", "balance"]

CONCEPTS: dict[str, tuple[Kind, list[str]]] = {
    # Income statement
    "revenue": ("flow", [
        "Revenues",
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "RevenueFromContractWithCustomerIncludingAssessedTax",
        "SalesRevenueNet",
        "RevenuesNetOfInterestExpense",  # banks and brokers
    ]),
    "cost_of_revenue": ("flow", [
        "CostOfRevenue",
        "CostOfGoodsAndServicesSold",
        "CostOfGoodsSold",
        "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization",
    ]),
    "gross_profit": ("flow", ["GrossProfit"]),
    "operating_income": ("flow", ["OperatingIncomeLoss"]),
    # Building block: operating income = revenue − total costs and expenses when not tagged.
    "costs_and_expenses": ("flow", ["CostsAndExpenses"]),
    "interest_expense": ("flow", [
        "InterestExpense",
        "InterestExpenseNonoperating",
        "InterestExpenseDebt",
        "InterestAndDebtExpense",
        "InterestExpenseBorrowings",
    ]),
    "interest_net_nonoperating": ("flow", ["InterestIncomeExpenseNonoperatingNet"]),
    "pretax_income": ("flow", [
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    ]),
    "pretax_domestic": ("flow", ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic"]),
    "pretax_foreign": ("flow", ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesForeign"]),
    "income_tax": ("flow", ["IncomeTaxExpenseBenefit"]),
    "net_income": ("flow", ["NetIncomeLoss", "ProfitLoss"]),
    "d_and_a": ("flow", [
        "DepreciationDepletionAndAmortization",
        "DepreciationAmortizationAndAccretionNet",
        "DepreciationAndAmortization",
    ]),
    "depreciation": ("flow", ["Depreciation"]),
    # For the risk and outlook scores (SPEC §6.7): Beneish's SG&A index and the free cash flow.
    "sga": ("flow", [
        "SellingGeneralAndAdministrativeExpense",
        "GeneralAndAdministrativeExpense",
    ]),
    "amortization_intangibles": ("flow", ["AmortizationOfIntangibleAssets"]),
    # Cash flow statement
    "cfo": ("flow", [
        "NetCashProvidedByUsedInOperatingActivities",
        "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ]),
    "capex": ("flow", [
        "PaymentsToAcquirePropertyPlantAndEquipment",
        "PaymentsToAcquireProductiveAssets",
    ]),
    # Balance sheet
    "total_assets": ("balance", ["Assets"]),
    "current_assets": ("balance", ["AssetsCurrent"]),
    "cash": ("balance", [
        "CashAndCashEquivalentsAtCarryingValue",
        "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    ]),
    "short_term_investments": ("balance", [
        "ShortTermInvestments",
        "MarketableSecuritiesCurrent",
        "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
    ]),
    "receivables": ("balance", [
        "AccountsReceivableNetCurrent",
        "ReceivablesNetCurrent",
        "AccountsNotesAndLoansReceivableNetCurrent",
        "AccountsAndOtherReceivablesNetCurrent",
        "AccountsReceivableNet",  # unclassified balance sheets (advisory firms, brokers)
    ]),
    "inventory": ("balance", ["InventoryNet", "InventoryFinishedGoodsNetOfReserves"]),
    "total_liabilities": ("balance", ["Liabilities"]),
    "liabilities_and_equity": ("balance", ["LiabilitiesAndStockholdersEquity"]),
    "equity_with_nci": ("balance", [
        "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    ]),
    "current_liabilities": ("balance", ["LiabilitiesCurrent"]),
    "long_term_liabilities": ("balance", ["LiabilitiesNoncurrent"]),
    "accounts_payable": ("balance", [
        "AccountsPayableCurrent",
        "AccountsPayableTradeCurrent",
        "AccountsPayableAndAccruedLiabilitiesCurrent",
        "AccountsPayableAndOtherAccruedLiabilitiesCurrent",
    ]),
    "debt_current": ("balance", ["DebtCurrent"]),
    "long_term_debt_current": ("balance", [
        "LongTermDebtCurrent",
        "LongTermDebtAndCapitalLeaseObligationsCurrent",
    ]),
    "short_term_borrowings": ("balance", [
        "ShortTermBorrowings",
        "NotesAndLoansPayableCurrent",
        "NotesAndLoansPayable",
        "OtherShortTermBorrowings",
    ]),
    "commercial_paper": ("balance", ["CommercialPaper"]),
    "long_term_debt_noncurrent": ("balance", [
        "LongTermDebtNoncurrent",
        "LongTermDebtAndCapitalLeaseObligations",
    ]),
    "long_term_debt_total": ("balance", ["LongTermDebt"]),
    "equity": ("balance", ["StockholdersEquity"]),
    "retained_earnings": ("balance", ["RetainedEarningsAccumulatedDeficit"]),
    "ppe_net": ("balance", [
        "PropertyPlantAndEquipmentNet",
        "PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization",
    ]),
}  # fmt: skip

# Tags that only approximate their concept: the value is used, with this note.
FLAGGED_TAGS: dict[str, str] = {
    "ProfitLoss": "includes minority interests",
    "RevenuesNetOfInterestExpense": "net revenue (after interest expense)",
    "CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization": "excludes depreciation",
    "InventoryFinishedGoodsNetOfReserves": "finished goods only",
    "AccountsPayableAndAccruedLiabilitiesCurrent": "includes accrued liabilities",
    "AccountsPayableAndOtherAccruedLiabilitiesCurrent": "includes accrued liabilities",
    "LongTermDebtAndCapitalLeaseObligationsCurrent": "includes finance leases",
    "LongTermDebtAndCapitalLeaseObligations": "includes finance leases",
    "GeneralAndAdministrativeExpense": "general and administrative only",
    "PaymentsToAcquireProductiveAssets": "all productive assets",
    "PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization": (  # noqa: E501
        "includes finance-lease assets"
    ),
}

TAXONOMY = "us-gaap"
UNIT = "USD"


def all_tags() -> list[tuple[str, str]]:
    """(concept, tag) for every tag `jobs.sec` stores, tags without the taxonomy prefix."""
    return [(c, t) for c, (_, tags) in CONCEPTS.items() for t in tags]
