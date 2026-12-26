import { beforeAll, expect, test } from "vitest";
import { importCsv } from "../../src/engine/importCsv.ts";
import { splitBatches } from "../../src/sql/splitBatches.ts";
import { EXAMPLES, sampleFiles } from "../../src/state/sample.ts";
import { testSession } from "../engine.ts";

let s: Awaited<ReturnType<typeof testSession>>;
const types: Record<string, string> = {};
beforeAll(async () => {
  s = await testSession();
  for (const f of sampleFiles()) {
    const t = await importCsv(s.db, f, { tableName: f.name.replace(".csv", "") });
    for (const c of t.columns) types[`${t.name}.${c.name}`] = c.type;
    await s.learn(t.name);
  }
});
const example = async (label: string) => {
  const out: (string | null)[][][] = [];
  for (const b of splitBatches(EXAMPLES.find((e) => e.label.startsWith(label))!.sql)) out.push(await s.run(b.sql));
  return out;
};

test("identifiers stay text where they must, and the rest get their types", () => {
  expect(types).toMatchObject({ "owners.OwnerId": "text", "hospitals.Zip": "text", "clinics.StateId": "text" });
  expect(types["pharmacies.Npi"]).toBe(types["npi_registry.Npi"]);
  expect(types["npi_registry.UpdatedOn"]).toBe("date");
});

test("every owner has a site, only clinics lack an owner, and every pharmacy has a registry record", async () => {
  const [, owners, zips] = await example("Who owns");
  // The 17 owners, then the clinics whose owner is not recorded.
  expect(owners).toHaveLength(18);
  expect(owners!.at(-1)).toEqual(["(not recorded)", null, "0", "88", "0", "27"]);
  expect(
    await s.run(
      "SELECT DISTINCT Kind FROM #sites s WHERE NOT EXISTS (SELECT 1 FROM owners o WHERE o.OwnerId = s.OwnerId)",
    ),
  ).toEqual([["Clinic"]]);
  expect(owners).toContainEqual(["Mass General Brigham", "Health system", "5", "3", "0", "4"]);
  expect(zips).toContainEqual(["Boston Medical Center - Brighton", "02135", "None listed", null, ""]);
  const [matched, extra] = await example("Match NPIs");
  expect(matched).toHaveLength(17);
  expect(matched!.every((r) => r[3])).toBe(true);
  expect(extra!.map((r) => r[0]).sort()).toEqual(["1417290131", "1891445615"]);
});

test("NPIs pass their check digit", async () => {
  // The Luhn check over the prefix 80840 and the number, as the standard defines it.
  for (const [npi] of await s.run("SELECT Npi FROM npi_registry")) {
    const digits = [...`80840${npi}`].reverse().map(Number);
    const sum = digits.reduce((n, d, i) => n + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0);
    expect([npi, sum % 10]).toEqual([npi, 0]);
  }
});

test("the other examples give the right answers", async () => {
  const [ranked] = await example("Rank");
  expect(ranked![0]).toEqual(["Mass General Brigham", "Massachusetts General Hospital", "1045", "1", "44.6"]);
  const [half] = await example("Running");
  // 5,680 beds in all: the fourth hospital passes half.
  expect(half!.map((r) => r[2])).toEqual(["1045", "1919", "2483", "2978"]);
  const [zips] = await example("One row");
  expect(zips).toContainEqual(["02114", "2", "CVS Charles River Plaza, CVS Charles Street"]);
  const [dates] = await example("Old");
  expect(dates).toHaveLength(19);
  const [, gaps] = await example("Find");
  expect(gaps!.map((r) => r[0])).toEqual([
    "02108",
    "02109",
    "02113",
    "02119",
    "02121",
    "02126",
    "02127",
    "02129",
    "02130",
    "02131",
    "02132",
    "02134",
    "02135",
    "02136",
    "02167",
    "02467",
  ]);
  expect(gaps).toContainEqual(["02130", "2", "7"]);
});
