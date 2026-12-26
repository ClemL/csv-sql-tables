// Boston hospitals, clinics and pharmacies and who owns them, so a first visit has something real to join. Public facts
// only, nothing about patients. A demonstration, not a directory to rely on:
// - hospitals: every acute and non-acute hospital in Boston on the state's list of licensed facilities (Department of
//   Public Health, September 8, 2026), with its facility ID and licensed beds. Clinics: a selection from that list.
// - pharmacies: a selection. NPIs and npi_registry: the federal NPI registry (NPPES), December 26, 2026.
const OWNERS = `OwnerId,OwnerName,OwnerType
01,Mass General Brigham,Health system
02,Beth Israel Lahey Health,Health system
03,Boston Medical Center Health System,Health system
04,Tufts Medicine,Health system
05,Boston Children's Hospital,Health system
06,Dana-Farber Cancer Institute,Health system
07,Fenway Health,Health center
08,Codman Square Health Center,Health center
09,The Dimock Center,Health center
10,Whittier Street Health Center,Health center
11,NeighborHealth,Health center
12,CVS Health,Retail chain
13,Walgreens,Retail chain
14,Stop & Shop,Retail chain
15,Hebrew SeniorLife,Health system
16,Shriners Children's,Health system
17,Commonwealth of Massachusetts,State
`;
const HOSPITALS = `StateId,HospitalName,OwnerId,Address,Neighborhood,Zip,LicensedBeds
2168,Massachusetts General Hospital,01,55 Fruit St,West End,02114,1045
2341,Brigham and Women's Hospital,01,75 Francis St,Longwood,02115,874
2048,Brigham and Women's Faulkner Hospital,01,1153 Centre St,Jamaica Plain,02130,249
2321,Spaulding Rehabilitation Hospital,01,300 First Ave,Charlestown,02129,132
2167,Mass Eye and Ear,01,243 Charles St,West End,02114,41
2069,Beth Israel Deaconess Medical Center - East,02,330 Brookline Ave,Longwood,02215,292
2092,Beth Israel Deaconess Medical Center - West,02,1 Deaconess Rd,Longwood,02215,495
2059,New England Baptist Hospital,02,125 Parker Hill Ave,Mission Hill,02120,118
2307,Boston Medical Center,03,830-840 Harrison Ave,South End,02118,564
2085,Boston Medical Center - Brighton,03,736 Cambridge St,Brighton,02135,291
2299,Tufts Medical Center,04,800 Washington St,Chinatown,02111,386
2139,Boston Children's Hospital,05,300 Longwood Ave,Longwood,02115,468
2221,Franciscan Children's,05,30 Warren St,Brighton,02135,112
2335,Dana-Farber Cancer Institute,06,450 Brookline Ave,Longwood,02215,30
2290,Hebrew Rehabilitation Center,15,1200 Centre St,Roslindale,02131,455
2316,Shriners Children's Boston,16,51 Blossom St,West End,02114,9
2821,Lemuel Shattuck Hospital,17,170 Morton St,Jamaica Plain,02130,119
`;
const CLINICS = `StateId,ClinicName,OwnerId,Address,Neighborhood,Zip
2HGL,Charlestown HealthCare Center,01,73 High St,Charlestown,02129
26XT,Brookside Community Health Center,01,3297 Washington St,Jamaica Plain,02130
27EO,Southern Jamaica Plain Health Center,01,640 Centre St,Jamaica Plain,02130
27L0,Bowdoin Street Health Center,02,230 Bowdoin St,Dorchester,02122
2WRI,Martha Eliot Health Center,05,75 Bickford St,Jamaica Plain,02130
4519,Fenway Health,07,1340 Boylston St,Fenway,02215
2X34,Codman Square Health Center,08,637 Washington St,Dorchester,02124
4012,The Dimock Center,09,45 Dimock St,Roxbury,02119
4144,Whittier Street Health Center,10,1290 Tremont St,Roxbury,02120
2VFP,NeighborHealth,11,20 Maverick Sq,East Boston,02128
`;
const PHARMACIES = `Npi,PharmacyName,OwnerId,Address,Neighborhood,Zip
1477125847,Bowdoin Street on-site pharmacy,02,230 Bowdoin St,Dorchester,02122
1083952329,BMC Shapiro Center Pharmacy,03,725 Albany St,South End,02118
1285065367,BMC Yawkey Pharmacy,03,850 Harrison Ave,South End,02118
1275647505,Fenway Pharmacy,07,1340 Boylston St,Fenway,02215
1104925569,CVS Charles River Plaza,12,191 Cambridge St,West End,02114
1144329434,CVS Charles Street,12,155 Charles St,Beacon Hill,02114
1013016476,CVS Massachusetts Avenue,12,231 Massachusetts Ave,Back Bay,02115
1316046618,CVS Longwood,12,350 Longwood Ave,Longwood,02115
1568561926,CVS Copley,12,587 Boylston St,Back Bay,02116
1457832933,CVS Harrison Avenue,12,341 Harrison Ave,South End,02118
1821197120,CVS Downtown,12,631 Washington St,Downtown,02111
1538268990,CVS Dorchester Avenue,12,2235 Dorchester Ave,Dorchester,02124
1609255959,CVS at Target Fenway,12,1341 Boylston St,Fenway,02215
1164437372,Walgreens Tremont Street,13,1630 Tremont St,Mission Hill,02120
1790790905,Walgreens Central Square,13,1 Central Sq,East Boston,02128
1518972710,Walgreens Boylston Street,13,841 Boylston St,Back Bay,02116
1972535854,Stop & Shop Pharmacy,14,1100 Massachusetts Ave,Dorchester,02125
`;
// The federal registry's own record for each pharmacy above, and for two more that BMC registered at 725 Albany St.
const NPI_REGISTRY = `Npi,LegalName,RegisteredAs,RegisteredOn,UpdatedOn
1477125847,"BETH ISRAEL LAHEY HEALTH PHARMACY, INC.","BILH PHARMACY, 230 BOWDOIN ST., DORCHESTER",2021-07-14,2021-07-26
1083952329,BOSTON MEDICAL CENTER CORPORATION,,2013-01-22,2026-09-02
1417290131,BOSTON MEDICAL CENTER CORPORATION,,2013-04-01,2026-09-02
1891445615,BOSTON MEDICAL CENTER CORPORATION,BMC PHARMACY AT SHAPIRO - SPECIALTY,2022-03-25,2026-09-02
1285065367,BOSTON MEDICAL CENTER CORP,,2013-11-27,2024-12-26
1275647505,"FENWAY COMMUNITY HEALTH CENTER, INC",FENWAY COMMUNITY HLTH PHARMACY,2006-08-17,2012-10-05
1104925569,CVS PHARMACY INC,CVS PHARMACY #01258,2006-09-22,2023-10-19
1144329434,CVS PHARMACY INC,CVS PHARMACY #00260,2006-09-22,2011-10-07
1013016476,CVS PHARMACY INC,CVS PHARMACY # 01259,2006-09-22,2011-10-13
1316046618,CVS PHARMACY INC,CVS PHARMACY #00524,2006-09-22,2011-10-07
1568561926,CVS PHARMACY INC,CVS PHARMACY #01217,2006-09-22,2011-10-13
1457832933,CVS PHARMACY INC,CVS PHARMACY #11082,2018-08-23,2018-10-25
1821197120,CVS PHARMACY INC,CVS PHARMACY # 05874,2006-09-22,2011-10-07
1538268990,CVS PHARMACY INC,CVS PHARMACY # 00720,2006-09-22,2013-01-15
1609255959,CVS PHARMACY INC.,CVS PHARMACY #17655,2015-05-20,2016-11-10
1164437372,WALGREEN CO,WALGREENS #07189,2006-07-29,2026-11-07
1790790905,WALGREEN CO,WALGREENS #05756,2006-07-29,2026-11-07
1518972710,WALGREEN CO,WALGREENS #02933,2006-07-29,2026-11-03
1972535854,THE STOP & SHOP SUPERMARKET COMPANY LLC,STOP AND SHOP PHARMACY #429,2006-07-07,2026-05-01
`;

export const sampleFiles = (): File[] =>
  Object.entries({
    owners: OWNERS,
    hospitals: HOSPITALS,
    clinics: CLINICS,
    pharmacies: PHARMACIES,
    npi_registry: NPI_REGISTRY,
  }).map(([name, text]) => new File([text], `${name}.csv`, { type: "text/csv" }));

const WHO_OWNS_WHAT = `-- Who owns what in Boston health care? Public facts about a selection of sites; no patient data.
-- 1. Stack three files into one table. #sites appears in the table list, ready to save as a CSV.
SELECT 'Hospital' AS Kind, HospitalName AS SiteName, OwnerId, Zip
INTO #sites
FROM hospitals
UNION ALL
SELECT 'Clinic', ClinicName, OwnerId, Zip FROM clinics
UNION ALL
SELECT 'Pharmacy', PharmacyName, OwnerId, Zip FROM pharmacies;

-- 2. Join by owner: how many sites of each kind, across how many ZIP codes?
SELECT o.OwnerName, o.OwnerType,
       SUM(CASE WHEN s.Kind = 'Hospital' THEN 1 ELSE 0 END) AS Hospitals,
       SUM(CASE WHEN s.Kind = 'Clinic' THEN 1 ELSE 0 END) AS Clinics,
       SUM(CASE WHEN s.Kind = 'Pharmacy' THEN 1 ELSE 0 END) AS Pharmacies,
       COUNT(DISTINCT s.Zip) AS ZipCodes
FROM owners o
JOIN #sites s ON s.OwnerId = o.OwnerId
GROUP BY o.OwnerName, o.OwnerType
ORDER BY COUNT(*) DESC, o.OwnerName;

-- 3. Join by ZIP code: which listed pharmacies share a hospital's ZIP code, and does the same owner run both?
SELECT h.HospitalName, h.Zip,
       ISNULL(p.PharmacyName, 'None listed') AS Pharmacy,
       po.OwnerName AS PharmacyOwner,
       CASE WHEN p.OwnerId = h.OwnerId THEN 'Yes' WHEN p.OwnerId IS NULL THEN '' ELSE 'No' END AS SameOwner
FROM hospitals h
LEFT JOIN pharmacies p ON p.Zip = h.Zip
LEFT JOIN owners po ON po.OwnerId = p.OwnerId
ORDER BY h.HospitalName, Pharmacy;
`;

/** Queries over the sample files, for the Examples menu and the palette. The first opens with the sample. */
export const EXAMPLES: readonly { readonly label: string; readonly sql: string }[] = [
  { label: "Who owns what: SELECT INTO and joins", sql: WHO_OWNS_WHAT },
  {
    label: "Match NPIs to the registry",
    sql: `-- Look up each pharmacy's NPI (National Provider Identifier) in the federal registry.
-- Our owner's name and the registry's legal name often differ; the identifier still matches.
SELECT p.Npi, p.PharmacyName, o.OwnerName, r.LegalName, r.RegisteredAs
FROM pharmacies p
JOIN owners o ON o.OwnerId = p.OwnerId
LEFT JOIN npi_registry r ON r.Npi = p.Npi
ORDER BY o.OwnerName, p.PharmacyName;

-- Registry records that match no pharmacy in our list.
SELECT r.*
FROM npi_registry r
WHERE NOT EXISTS (SELECT 1 FROM pharmacies p WHERE p.Npi = r.Npi);
`,
  },
  {
    label: "Rank and share: window functions",
    sql: `-- Rank each owner's hospitals by licensed beds, with each hospital's share of that owner's beds.
SELECT o.OwnerName, h.HospitalName, h.LicensedBeds,
       ROW_NUMBER() OVER (PARTITION BY o.OwnerName ORDER BY h.LicensedBeds DESC) AS RankForOwner,
       CAST(100.0 * h.LicensedBeds / SUM(h.LicensedBeds) OVER (PARTITION BY o.OwnerName) AS decimal(5, 1)) AS PctOfOwner
FROM hospitals h
JOIN owners o ON o.OwnerId = h.OwnerId
ORDER BY SUM(h.LicensedBeds) OVER (PARTITION BY o.OwnerName) DESC, RankForOwner;
`,
  },
  {
    label: "Running total: a common table expression",
    sql: `-- How few hospitals hold half of Boston's licensed beds?
WITH running AS (
  SELECT HospitalName, LicensedBeds,
         SUM(LicensedBeds) OVER (ORDER BY LicensedBeds DESC, HospitalName ROWS UNBOUNDED PRECEDING) AS BedsSoFar,
         SUM(LicensedBeds) OVER () AS AllBeds
  FROM hospitals
)
SELECT HospitalName, LicensedBeds, BedsSoFar,
       CAST(100.0 * BedsSoFar / AllBeds AS decimal(5, 1)) AS PctSoFar
FROM running
WHERE BedsSoFar - LicensedBeds < AllBeds / 2.0
ORDER BY BedsSoFar;
`,
  },
  {
    label: "One row per ZIP code: STRING_AGG",
    sql: `-- Every listed pharmacy in a ZIP code, in one cell.
SELECT Zip, COUNT(*) AS Pharmacies,
       STRING_AGG(PharmacyName, ', ') WITHIN GROUP (ORDER BY PharmacyName) AS Names
FROM pharmacies
GROUP BY Zip
ORDER BY COUNT(*) DESC, Zip;
`,
  },
  {
    label: "Old records: date math",
    sql: `-- Which registry records have gone longest without an update?
SELECT Npi, LegalName, RegisteredOn, UpdatedOn,
       DATEDIFF(day, UpdatedOn, GETDATE()) AS DaysSinceUpdate,
       DATEPART(year, UpdatedOn) - DATEPART(year, RegisteredOn) AS YearsBetween,
       CASE WHEN UpdatedOn < DATEADD(year, -10, GETDATE()) THEN 'Over 10 years' ELSE '' END AS Flag
FROM npi_registry
ORDER BY UpdatedOn, Npi;
`,
  },
  {
    label: "Find the gaps: EXCEPT",
    sql: `-- ZIP codes with a hospital or clinic but no listed pharmacy, and what is there.
SELECT Zip INTO #gaps
FROM (SELECT Zip FROM hospitals UNION SELECT Zip FROM clinics) s
EXCEPT
SELECT Zip FROM pharmacies;

SELECT g.Zip, h.HospitalName, c.ClinicName
FROM #gaps g
LEFT JOIN hospitals h ON h.Zip = g.Zip
LEFT JOIN clinics c ON c.Zip = g.Zip
ORDER BY g.Zip, h.HospitalName, c.ClinicName;
`,
  },
];
