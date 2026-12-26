import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { SECURITY_HEADERS } from "../../security-headers.ts";

test("vercel.json serves exactly the headers the tests run under", () => {
  const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  const served = Object.fromEntries(
    vercel.headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]),
  );
  expect(served).toEqual(SECURITY_HEADERS);
});
