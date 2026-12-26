import { expect, test } from "vitest";
import type { QueryEngine, TableInfo } from "../../src/engine/QueryEngine.ts";
import { localTimestamp, runScript, whyNotInto } from "../../src/state/queryService.ts";
import { polyglot } from "../engine.ts";

const table = (name: string, origin: TableInfo["origin"]): TableInfo => ({
  name,
  origin,
  rowCount: 1,
  saved: origin === "file",
  columns: [{ name: "a", type: "text" }],
});

/** Records what it is asked to do. */
function fakeEngine(tables: TableInfo[]) {
  const log: string[] = [];
  const engine = {
    listTables: async () => [...tables],
    run: async (sql: string) => {
      log.push(sql);
      return { columns: [], rows: [], truncated: false, elapsedMs: 1 };
    },
    createTable: async (name: string) => {
      log.push(`create ${name}`);
      const t = table(name, "derived");
      tables.push(t);
      return t;
    },
    dropTable: async (name: string) => {
      log.push(`drop ${name}`);
      tables.splice(
        tables.findIndex((t) => t.name === name),
        1,
      );
    },
  };
  return { log, engine: engine as unknown as QueryEngine };
}
const run = (script: string, tables: TableInfo[]) => {
  const f = fakeEngine(tables);
  return runScript(script, { engine: f.engine, polyglot, signal: new AbortController().signal }).then((o) => ({
    ...o,
    log: f.log,
  }));
};

test("INTO: #name is replaced, name is not, a file never is, and prefixes cannot clash", () => {
  const tables = [table("claims", "file"), table("#t", "derived"), table("u", "derived")];
  expect(whyNotInto("#new", tables)).toBeNull();
  expect(whyNotInto("#T", tables)).toBeNull();
  expect(whyNotInto("u", tables)).toContain("already exists");
  expect(whyNotInto("#claims", tables)).toContain("loaded file");
  expect(whyNotInto("claims", tables)).toContain("loaded file");
  expect(whyNotInto("t", tables)).toContain("same table");
  expect(whyNotInto("#u", tables)).toContain("same table");
});

test("statements run in order, see earlier ones, and stop at the first error", async () => {
  const script = "SELECT a INTO #x FROM claims;\nSELECT a FROM #x;\nSELECT a FROM nope;\nSELECT 9";
  const o = await run(script, [table("claims", "file")]);
  expect(o.status).toBe("error");
  expect(o.log).toEqual(["create #x", "SELECT a FROM x"]);
  expect(o.messages.map((m) => m.kind)).toEqual(["info", "info", "error"]);
  expect(script.slice(o.errorAt!.start, o.errorAt!.end)).toBe("nope");
});

test("dropping a file says the file is untouched; dropping nothing is an error without IF EXISTS", async () => {
  expect((await run("DROP TABLE claims", [table("claims", "file")])).messages[0]!.text).toContain(
    "on disk is unchanged",
  );
  expect((await run("DROP TABLE x", [])).status).toBe("error");
  expect((await run("DROP TABLE IF EXISTS x", [])).status).toBe("ok");
});

test("GETDATE() is local time", () => {
  expect(localTimestamp(new Date(2026, 0, 2, 3, 4, 5, 6))).toBe("2026-01-02 03:04:05.006");
});
