import { expect, it } from "vitest";
import { companyName } from "@/lib/names";

it.each([
  ["Coca-Cola Company (The) Common Stock", "The Coca-Cola Company"],
  ["Berkshire Hathaway Inc. Class B Common Stock", "Berkshire Hathaway Inc."],
  ["Realty Income Corporation Common Stock", "Realty Income Corporation"],
  ["Toyota Motor Corporation American Depositary Shares (each representing ten)", "Toyota Motor Corporation"],
  ["Brookfield Property Partners L.P. Limited Partnership Units", "Brookfield Property Partners L.P."],
  ["Plain Name", "Plain Name"],
  // Nasdaq's file: the company, a dash, the type of security.
  ["Apple Inc. - Common Stock", "Apple Inc."],
  ["Alphabet Inc. - Class C Capital Stock", "Alphabet Inc."],
  ["Liberty Media Corporation - Series A Liberty Live Group Common Stock", "Liberty Media Corporation"],
  ["PDD Holdings Inc. - American Depositary Shares, each representing four Class A ordinary shares", "PDD Holdings Inc."],
  ["Arm Holdings plc - American Depositary Shares", "Arm Holdings plc"],
  ["ASML Holding N.V. - New York Registry Shares", "ASML Holding N.V."],
  ["MDB Capital Holdings, LLC - Class A common", "MDB Capital Holdings, LLC"],
  ["Cheesecake Factory Incorporated (The) - Common Stock", "The Cheesecake Factory Incorporated"],
  ["Example Technologies, Inc. Common Stock - Common Stock", "Example Technologies, Inc."],
  ["Ares Capital Corporation - Closed End Fund", "Ares Capital Corporation"],
  ["Banco Santander - Chile ADS", "Banco Santander - Chile"], // the dash is part of the name
])("%s -> %s", (raw, expected) => {
  expect(companyName(raw)).toBe(expected);
});
