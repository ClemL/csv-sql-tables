// Boston hospitals, clinics and pharmacies and who owns them, so a first visit has something real to join. Public facts
// as of December 2026, as a demonstration: a selection, not a directory to rely on, and nothing about patients.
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
`;
const HOSPITALS = `HospitalName,OwnerId,Address,Neighborhood,Zip
Massachusetts General Hospital,01,55 Fruit St,West End,02114
Brigham and Women's Hospital,01,75 Francis St,Longwood,02115
Brigham and Women's Faulkner Hospital,01,1153 Centre St,Jamaica Plain,02130
Spaulding Rehabilitation Hospital,01,300 First Ave,Charlestown,02129
Beth Israel Deaconess Medical Center,02,330 Brookline Ave,Longwood,02215
New England Baptist Hospital,02,125 Parker Hill Ave,Mission Hill,02120
Boston Medical Center,03,1 Boston Medical Center Pl,South End,02118
Boston Medical Center - Brighton,03,736 Cambridge St,Brighton,02135
Tufts Medical Center,04,800 Washington St,Chinatown,02111
Boston Children's Hospital,05,300 Longwood Ave,Longwood,02115
Dana-Farber Cancer Institute,06,450 Brookline Ave,Longwood,02215
`;
const CLINICS = `ClinicName,OwnerId,Address,Neighborhood,Zip
Charlestown HealthCare Center,01,73 High St,Charlestown,02129
Brookside Community Health Center,01,3297 Washington St,Jamaica Plain,02130
Southern Jamaica Plain Health Center,01,640 Centre St,Jamaica Plain,02130
Bowdoin Street Health Center,02,230 Bowdoin St,Dorchester,02122
Martha Eliot Health Center,05,75 Bickford St,Jamaica Plain,02130
Fenway Health,07,1340 Boylston St,Fenway,02215
Codman Square Health Center,08,637 Washington St,Dorchester,02124
The Dimock Center,09,55 Dimock St,Roxbury,02119
Whittier Street Health Center,10,1290 Tremont St,Roxbury,02120
NeighborHealth,11,10 Gove St,East Boston,02128
`;
const PHARMACIES = `PharmacyName,OwnerId,Address,Neighborhood,Zip
Bowdoin Street on-site pharmacy,02,230 Bowdoin St,Dorchester,02122
BMC Shapiro Center Pharmacy,03,725 Albany St,South End,02118
BMC Yawkey Pharmacy,03,850 Harrison Ave,South End,02118
Fenway Pharmacy,07,1340 Boylston St,Fenway,02215
CVS Charles River Plaza,12,191 Cambridge St,West End,02114
CVS Charles Street,12,155 Charles St,Beacon Hill,02114
CVS Massachusetts Avenue,12,231 Massachusetts Ave,Back Bay,02115
CVS Longwood,12,350 Longwood Ave,Longwood,02115
CVS Copley,12,587 Boylston St,Back Bay,02116
CVS Harrison Avenue,12,341 Harrison Ave,South End,02118
CVS Downtown,12,631 Washington St,Downtown,02111
CVS Dorchester Avenue,12,2235 Dorchester Ave,Dorchester,02124
CVS at Target Fenway,12,1341 Boylston St,Fenway,02215
Walgreens Tremont Street,13,1630 Tremont St,Mission Hill,02120
Walgreens Central Square,13,1 Central Sq,East Boston,02128
Walgreens Boylston Street,13,841 Boylston St,Back Bay,02116
Stop & Shop Pharmacy,14,1100 Massachusetts Ave,Dorchester,02125
`;

export const sampleFiles = (): File[] =>
  Object.entries({ owners: OWNERS, hospitals: HOSPITALS, clinics: CLINICS, pharmacies: PHARMACIES }).map(
    ([name, text]) => new File([text], `${name}.csv`, { type: "text/csv" }),
  );

export const SAMPLE_SQL = `-- Who owns what in Boston health care? Public facts for a selection of sites; no patient data.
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
