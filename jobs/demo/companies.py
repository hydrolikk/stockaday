"""The demo's fictional companies: six sectors of six, so every sector comparison has peers.

Names and descriptions are invented. Each sector has a typical profile (valuation, margins,
volatility, how much it moves with the market) and each company varies around it.
"""

from __future__ import annotations

from dataclasses import dataclass

# The demo's CIKs start here: far above any real SEC CIK, so they can never collide.
CIK_BASE = 990_000_000


@dataclass(frozen=True)
class Sector:
    name: str  # must match sic_sector() for the companies' SIC codes
    pe: float  # typical price / earnings
    net_margin: float
    gross_margin: float | None  # None: no cost of revenue (banks, insurers)
    growth: float  # yearly revenue growth
    vol: float  # yearly volatility of the stock's own (non-market) moves
    beta: float
    leverage: float  # liabilities / assets
    dividend_yield: float


@dataclass(frozen=True)
class Company:
    ticker: str
    name: str
    sector: Sector
    sic: int
    sic_description: str
    business: str  # one or two plain sentences: what it does

    @property
    def index(self) -> int:
        return COMPANIES.index(self)

    @property
    def cik(self) -> int:
        return CIK_BASE + self.index + 1


TECH = Sector("Technology", 32, 0.21, 0.68, 0.14, 0.30, 1.25, 0.45, 0.004)
HEALTH = Sector("Health Care", 22, 0.15, 0.70, 0.08, 0.26, 0.85, 0.50, 0.012)
FIN = Sector("Financials", 12, 0.24, None, 0.05, 0.20, 1.05, 0.88, 0.028)
ENERGY = Sector("Energy", 11, 0.11, 0.32, 0.03, 0.28, 0.95, 0.52, 0.038)
STAPLES = Sector("Consumer Staples", 21, 0.10, 0.42, 0.04, 0.14, 0.60, 0.62, 0.027)
INDUSTRIALS = Sector("Industrials", 19, 0.09, 0.30, 0.06, 0.20, 1.05, 0.60, 0.016)

COMPANIES: list[Company] = [
    # Technology
    Company(
        "BRWV",
        "Brightwave Software Inc.",
        TECH,
        3572,
        "Computer Storage Devices",
        "Brightwave makes storage systems and the software that runs them, sold to companies"
        " that keep large amounts of data in their own data centres.",
    ),
    Company(
        "QNTL",
        "Quantel Microsystems Corp.",
        TECH,
        3674,
        "Semiconductors & Related Devices",
        "Quantel designs low-power chips for phones, cars and factory sensors and has them"
        " made by outside foundries.",
    ),
    Company(
        "CLMR",
        "Cloudmere Systems Inc.",
        TECH,
        3663,
        "Radio & TV Broadcasting & Communications Equipment",
        "Cloudmere builds the radio equipment that mobile networks put on their towers, and"
        " sells support contracts for it.",
    ),
    Company(
        "LMCR",
        "Lumacore Devices Inc.",
        TECH,
        3674,
        "Semiconductors & Related Devices",
        "Lumacore makes laser and optical chips used in fibre networks and data centres.",
    ),
    Company(
        "NTHB",
        "Netharbor Corp.",
        TECH,
        3576,
        "Computer Communications Equipment",
        "Netharbor sells network switches and firewalls to mid-sized businesses.",
    ),
    Company(
        "PXFD",
        "Pixelfield Labs Inc.",
        TECH,
        3577,
        "Computer Peripheral Equipment, NEC",
        "Pixelfield makes displays and cameras for laptops, cars and medical devices.",
    ),
    # Health Care
    Company(
        "ADRN",
        "Adrenna Therapeutics Inc.",
        HEALTH,
        2834,
        "Pharmaceutical Preparations",
        "Adrenna develops and sells prescription drugs for heart and kidney disease.",
    ),
    Company(
        "MDVI",
        "Medivio Instruments Corp.",
        HEALTH,
        3841,
        "Surgical & Medical Instruments & Apparatus",
        "Medivio makes surgical tools and the single-use parts hospitals buy for them.",
    ),
    Company(
        "CRVA",
        "Corvana Pharma Inc.",
        HEALTH,
        2834,
        "Pharmaceutical Preparations",
        "Corvana sells generic medicines to pharmacies and hospital groups.",
    ),
    Company(
        "HLXB",
        "Helixbay Biosciences Inc.",
        HEALTH,
        2836,
        "Biological Products (No Diagnostic Substances)",
        "Helixbay makes vaccines and blood-plasma treatments.",
    ),
    Company(
        "OSTM",
        "Osteon Medical Inc.",
        HEALTH,
        3842,
        "Orthopedic, Prosthetic & Surgical Appliances & Supplies",
        "Osteon makes knee and hip implants and the instruments used to fit them.",
    ),
    Company(
        "VTLS",
        "Vitalis Diagnostics Corp.",
        HEALTH,
        3845,
        "Electromedical & Electrotherapeutic Apparatus",
        "Vitalis makes heart monitors and the software that reads their results.",
    ),
    # Financials
    Company(
        "HRBK",
        "Harborline Bancorp",
        FIN,
        6022,
        "State Commercial Banks",
        "Harborline is a regional bank: deposits, home loans and loans to local businesses.",
    ),
    Company(
        "SMTF",
        "Summitfield Financial Corp.",
        FIN,
        6021,
        "National Commercial Banks",
        "Summitfield runs a national consumer bank with credit cards and car loans.",
    ),
    Company(
        "KSTL",
        "Keystall Insurance Group",
        FIN,
        6331,
        "Fire, Marine & Casualty Insurance",
        "Keystall insures homes, cars and small businesses.",
    ),
    Company(
        "TRMN",
        "Trimont Capital Inc.",
        FIN,
        6211,
        "Security Brokers, Dealers & Flotation Companies",
        "Trimont runs an online brokerage and advises companies on raising money.",
    ),
    Company(
        "ASLF",
        "Aslow Life Holdings Inc.",
        FIN,
        6311,
        "Life Insurance",
        "Aslow sells life insurance and retirement savings products.",
    ),
    Company(
        "PRVA",
        "Provana Payments Corp.",
        FIN,
        6199,
        "Finance Services",
        "Provana processes card payments for shops and online stores.",
    ),
    # Energy
    Company(
        "RDGP",
        "Ridgepoint Energy Inc.",
        ENERGY,
        1311,
        "Crude Petroleum & Natural Gas",
        "Ridgepoint drills for oil and natural gas in Texas and New Mexico.",
    ),
    Company(
        "BSNR",
        "Basinrock Resources Corp.",
        ENERGY,
        1311,
        "Crude Petroleum & Natural Gas",
        "Basinrock produces natural gas from shale fields in the north-east.",
    ),
    Company(
        "GLFR",
        "Gulfreach Refining Co.",
        ENERGY,
        2911,
        "Petroleum Refining",
        "Gulfreach runs three refineries that turn crude oil into fuel.",
    ),
    Company(
        "TDLW",
        "Tidalway Offshore Inc.",
        ENERGY,
        1381,
        "Drilling Oil & Gas Wells",
        "Tidalway rents drilling rigs and crews to oil companies working at sea.",
    ),
    Company(
        "PRSN",
        "Prairie Sun Midstream Corp.",
        ENERGY,
        1389,
        "Oil & Gas Field Services, NEC",
        "Prairie Sun services wells and moves oil and gas through its gathering pipes.",
    ),
    Company(
        "CNDL",
        "Candlewell Petroleum Inc.",
        ENERGY,
        2911,
        "Petroleum Refining",
        "Candlewell refines oil and sells fuel through its own petrol stations.",
    ),
    # Consumer Staples
    Company(
        "ORCH",
        "Orchard Lane Foods Inc.",
        STAPLES,
        2030,
        "Canned, Frozen & Preserved Fruit, Veg & Food Specialties",
        "Orchard Lane makes frozen vegetables and ready meals sold in supermarkets.",
    ),
    Company(
        "BRKW",
        "Brookwell Beverages Co.",
        STAPLES,
        2086,
        "Bottled & Canned Soft Drinks & Carbonated Waters",
        "Brookwell makes sparkling water and iced tea.",
    ),
    Company(
        "HMSD",
        "Homestead Household Corp.",
        STAPLES,
        2840,
        "Soap, Detergents, Cleaning Preparations, Perfumes, Cosmetics",
        "Homestead makes laundry detergent, dish soap and cleaning sprays.",
    ),
    Company(
        "GRNM",
        "Greenmeadow Grocers Inc.",
        STAPLES,
        5411,
        "Retail-Grocery Stores",
        "Greenmeadow runs 400 grocery stores in the Midwest.",
    ),
    Company(
        "WHTF",
        "Wheatfield Baking Co.",
        STAPLES,
        2050,
        "Bakery Products",
        "Wheatfield bakes bread and snack cakes sold under its own brands.",
    ),
    Company(
        "PLMR",
        "Palmera Personal Care Inc.",
        STAPLES,
        2844,
        "Perfumes, Cosmetics & Other Toilet Preparations",
        "Palmera makes shampoo, skin cream and sun cream.",
    ),
    # Industrials
    Company(
        "IRNG",
        "Irongate Machinery Corp.",
        INDUSTRIALS,
        3531,
        "Construction Machinery & Equip",
        "Irongate makes excavators and loaders and rents them through dealers.",
    ),
    Company(
        "SKYF",
        "Skyfreight Logistics Inc.",
        INDUSTRIALS,
        4731,
        "Arrangement of Transportation of Freight & Cargo",
        "Skyfreight books air and sea freight for importers and exporters.",
    ),
    Company(
        "RLCR",
        "Railcrest Corp.",
        INDUSTRIALS,
        4011,
        "Railroads, Line-Haul Operating",
        "Railcrest runs a freight railway across the southern states.",
    ),
    Company(
        "AERV",
        "Aerovance Components Inc.",
        INDUSTRIALS,
        3728,
        "Aircraft Parts & Auxiliary Equipment, NEC",
        "Aerovance makes landing gear and engine parts for aircraft makers and airlines.",
    ),
    Company(
        "VLTM",
        "Voltmark Electric Co.",
        INDUSTRIALS,
        3560,
        "General Industrial Machinery & Equipment",
        "Voltmark makes pumps, compressors and the motors that drive them.",
    ),
    Company(
        "CRSW",
        "Crosswell Building Products Inc.",
        INDUSTRIALS,
        3440,
        "Fabricated Structural Metal Products",
        "Crosswell makes steel frames, doors and roofing for warehouses and factories.",
    ),
]

BY_TICKER = {c.ticker: c for c in COMPANIES}
