import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { statsOf, toInList, toMarkdown, toTsv } from "../../src/state/copyFormats.ts";
import { DISPLAY, DISPLAY_KEYS } from "../../src/state/display.ts";

test("boot.js applies the same settings, choices and defaults as the dialog", () => {
  const boot = readFileSync("public/boot.js", "utf8");
  for (const key of DISPLAY_KEYS) {
    const { attribute, choices, fallback } = DISPLAY[key];
    const listed = JSON.parse(new RegExp(`${key}: (\\[.*\\])`).exec(boot)![1]!) as string[];
    expect(listed).toEqual([attribute, ...choices.map((c) => c.id).filter((id) => id !== fallback)]);
  }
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
