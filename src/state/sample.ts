// Two small invented files, so a first visit has something to query. No real patient, drug price or pharmacy is in them.
const DRUGS = [
  ["00002323230", "Samplatin 10 mg", "Tablet"],
  ["00093721410", "Demoprofen 200 mg", "Tablet"],
  ["55111068405", "Examplol 25 mg", "Capsule"],
  ["00781107801", "Testacillin 500 mg", "Capsule"],
  ["68180051501", "Mockstatin 20 mg", "Tablet"],
];

export function sampleFiles(): File[] {
  const claims = ["ClaimId,MRN,NDC,Pharmacy,FillDate,Qty,Paid"];
  // A fixed sequence, so everyone sees the same rows.
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const pharmacies = ["Oak Hill", "Riverside", "Bayview", "Lakeside"];
  for (let i = 1; i <= 240; i++) {
    const day = new Date(Date.UTC(2026, 0, 1 + next(330))).toISOString().slice(0, 10);
    claims.push(
      [
        1000 + i,
        String(next(90) + 412).padStart(7, "0"),
        DRUGS[next(DRUGS.length)]![0],
        pharmacies[next(pharmacies.length)],
        day,
        [30, 60, 90][next(3)],
        `${next(180) + 4}.${String(next(100)).padStart(2, "0")}`,
      ].join(","),
    );
  }
  const file = (name: string, lines: string[]) => new File([`${lines.join("\n")}\n`], name, { type: "text/csv" });
  return [file("claims.csv", claims), file("drugs.csv", ["NDC,DrugName,Form", ...DRUGS.map((d) => d.join(","))])];
}

export const SAMPLE_SQL = `-- Claims and paid amount by drug. #totals appears in the table list, ready to save.
SELECT c.NDC, d.DrugName, COUNT(*) AS Claims, SUM(c.Paid) AS Paid
INTO #totals
FROM claims c
LEFT JOIN drugs d ON d.NDC = c.NDC
GROUP BY c.NDC, d.DrugName;

SELECT TOP 10 NDC + ' - ' + ISNULL(DrugName, 'Unknown') AS Label, Claims, Paid
FROM #totals
ORDER BY Paid DESC;
`;
