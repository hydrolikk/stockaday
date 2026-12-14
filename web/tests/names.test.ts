import { expect, it } from "vitest";
import { companyName } from "@/lib/names";

it.each([
  ["Coca-Cola Company (The) Common Stock", "The Coca-Cola Company"],
  ["Berkshire Hathaway Inc. Class B Common Stock", "Berkshire Hathaway Inc."],
  ["Realty Income Corporation Common Stock", "Realty Income Corporation"],
  ["Toyota Motor Corporation American Depositary Shares (each representing ten)", "Toyota Motor Corporation"],
  ["Brookfield Property Partners L.P. Limited Partnership Units", "Brookfield Property Partners L.P."],
  ["Plain Name", "Plain Name"],
])("%s -> %s", (raw, expected) => {
  expect(companyName(raw)).toBe(expected);
});
