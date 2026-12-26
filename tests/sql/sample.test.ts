import { expect, test } from "vitest";
import { importCsv } from "../../src/engine/importCsv.ts";
import { splitBatches } from "../../src/sql/splitBatches.ts";
import { SAMPLE_SQL, sampleFiles } from "../../src/state/sample.ts";
import { testSession } from "../engine.ts";

test("the sample files join completely and the sample query runs", async () => {
  const s = await testSession();
  for (const f of sampleFiles()) {
    const t = await importCsv(s.db, f, { tableName: f.name.replace(".csv", "") });
    for (const c of t.columns) expect([t.name, c.name, c.type]).toEqual([t.name, c.name, "text"]);
    await s.learn(t.name);
  }
  const results = [];
  for (const b of splitBatches(SAMPLE_SQL)) results.push(await s.run(b.sql));
  // Every owner has a site and every site an owner.
  expect(results[1]).toHaveLength(14);
  expect(await s.run("SELECT COUNT(*) FROM #sites s JOIN owners o ON o.OwnerId = s.OwnerId")).toEqual([["38"]]);
  expect(results[1]).toContainEqual(["Mass General Brigham", "Health system", "4", "3", "0", "4"]);
  expect(results[2]).toContainEqual([
    "Boston Medical Center",
    "02118",
    "BMC Yawkey Pharmacy",
    "Boston Medical Center Health System",
    "Yes",
  ]);
  expect(results[2]).toContainEqual(["Boston Medical Center - Brighton", "02135", "None listed", null, ""]);
});
