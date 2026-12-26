import { expect, test } from "vitest";
import { columnNames, detectDelimiter, tableNameFor } from "../../src/engine/csvSample.ts";

test("table names", () => {
  expect(tableNameFor("claims.csv", [])).toBe("claims");
  expect(tableNameFor("2024 Q1-claims.csv", [])).toBe("_2024_Q1_claims");
  expect(tableNameFor("Claims.csv", ["claims", "#claims_2"])).toBe("Claims_3");
  expect(tableNameFor("a.b.csv", [])).toBe("a_b");
});

test("a numbered name does not take one the file already uses", () => {
  expect(columnNames(["a", "a", "a_2"], 3)).toEqual(["a", "a_3", "a_2"]);
});

test("commas in text do not outvote the real delimiter", () => {
  expect(detectDelimiter("name|address\nAnn|1 Main St, Arlington, MA\nBob|2 Elm St\n", true)).toBe("|");
  expect(detectDelimiter("just one column\nx\n", true)).toBe(",");
});
