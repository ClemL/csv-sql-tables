import { afterEach, expect, test } from "vitest";
import { linesAt, scanRecords, setChunkSize } from "../../src/engine/scanCsv.ts";

afterEach(() => setChunkSize(4 * 1024 * 1024));

const text = 'a,b\r\n1,"x ""y"", \r\nz"\n\n2,5"" pipe\r3,""\r\n4,"q"';

test.each([1, 2, 3, 5, 7, 1000])(
  "records, endings and quotes do not depend on where chunks fall (%i bytes)",
  async (n) => {
    setChunkSize(n);
    const scan = await scanRecords(new Blob([text]), ",");
    expect(scan.records).toBe(5);
    expect(await scan.data.text()).toBe('a,b\n1,"x ""y"", \r\nz"\n\n2,5"" pipe\n3,""\n4,"q"');
    expect(await linesAt(new Blob(["a\r\nb\rc\nd"]), [0, 3, 5, 7])).toEqual([1, 2, 3, 4]);
  },
);
