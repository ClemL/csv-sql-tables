import { expect, test } from "vitest";
import { splitBatches } from "../../src/sql/splitBatches.ts";

const parts = (s: string) => splitBatches(s).map((p) => p.sql);

test("semicolons and GO separate statements; empty ones disappear", () => {
  expect(parts("SELECT 1; SELECT 2\nGO\nSELECT 3\r\ngo -- done\r\n;;")).toEqual(["SELECT 1", "SELECT 2", "SELECT 3"]);
});

test("separators inside strings, names and comments are text", () => {
  expect(parts("SELECT ';' AS [a;b], \"c;d\" -- x;\n/* ; /* nested ; */ GO\nGO\n */ FROM t")).toHaveLength(1);
  expect(parts("SELECT 'it''s;' ; SELECT GO FROM t")).toEqual(["SELECT 'it''s;'", "SELECT GO FROM t"]);
  expect(parts("-- only a comment\n")).toEqual([]);
});

test("positions point into the script", () => {
  const script = "SELECT 1;\n\n  SELECT nope";
  const [, second] = splitBatches(script);
  expect(script.slice(second!.start)).toBe("SELECT nope");
});
