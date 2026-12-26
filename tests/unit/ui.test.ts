import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { statsOf, toInList, toMarkdown, toTsv } from "../../src/state/copyFormats.ts";
import { DISPLAY, DISPLAY_KEYS } from "../../src/state/display.ts";
import { parseChangelog } from "../../src/ui/changelog.ts";
import { formatChangelogEntry } from "../../src/ui/eastern-time.ts";
import { INSTALL_CAPTURE_SCRIPT } from "../../src/ui/install.ts";

test("boot.js applies the same settings, choices and defaults as the dialog", () => {
  const boot = readFileSync("public/boot.js", "utf8");
  for (const key of DISPLAY_KEYS) {
    const { attribute, choices, fallback } = DISPLAY[key];
    const listed = JSON.parse(new RegExp(`${key}: (\\[.*\\])`).exec(boot)![1]!) as string[];
    expect(listed).toEqual([attribute, ...choices.map((c) => c.id).filter((id) => id !== fallback)]);
  }
});

test("boot.js keeps the browser's install offer", () => {
  expect(readFileSync("public/boot.js", "utf8")).toContain(INSTALL_CAPTURE_SCRIPT);
});

test("every changelog line has a UTC time that reads as Eastern time, oldest first", () => {
  const lines = parseChangelog(readFileSync("src/updates.txt", "utf8"));
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    expect(line).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z - \S/);
    expect(formatChangelogEntry(line)).toMatch(/E[SD]T - /);
  }
  expect([...lines].sort()).toEqual(lines);
});

describe("copy formats", () => {
  test("cells with tabs, quotes or line breaks are quoted for Excel", () => {
    expect(
      toTsv(
        ["a", "b"],
        [
          ["x\ty", 'say "hi"'],
          [null, "00012"],
        ],
      ),
    ).toBe('a\tb\n"x\ty"\t"say ""hi"""\n\t00012');
  });
  test("Markdown escapes the characters that would break the table", () => {
    expect(toMarkdown(["a", "n"], [["x|y", "1"]], [false, true])).toContain("x\\|y");
  });
  test("an IN list quotes text, doubles quotes, and leaves numbers bare", () => {
    expect(toInList([["O'Neil"], ["00123"], ["00123"], [null]], false)).toBe("('O''Neil', '00123')");
    expect(toInList([["1"], ["2"]], true)).toBe("(1, 2)");
  });
  test("sums are exact where floating point is not", () => {
    expect(statsOf([["0.1"], ["0.2"], [null]], true)).toMatchObject({ nonNull: 2, distinct: 2, sum: "0.3" });
  });
});
