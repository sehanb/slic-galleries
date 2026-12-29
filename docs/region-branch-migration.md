# Region & branch migration

> **Historical record.** This report describes a one-off data conversion made for the former static site (tag
> `pre-react-baseline`); the scripts named here were removed with the static implementation. The current rules are in
> `docs/database-schema.md` and `docs/architecture.md`.


Source: `region branches.xls` (144 records), exported to `tools/source/region-branches.csv`. Re-run with `node tools/migrate-branches.mjs`.

## Summary

| | |
|---|---|
| Imported branches | 143 |
| Operational regions | 16 |
| Excluded records | 100 Miscellaneous (Miscellaneous) |
| Existing branches matched | 103 (kept their branch_id and coordinates) |
| Newly added branches | 40 |
| Legacy branch references | 0 |
| Unmatched employee references | 0 |
| Unmatched submission references | 0 |
| Common branch | Head Office (code HO) — outside the 16 regions and the 143 |
| Branches without verified coordinates | 53 — all 53 shown on the map with approximate TEST coordinates (tools/source/branch-coordinates-test.csv) |

## Branches per region

| region_id | Region | Branches |
|---|---|---|
| 1 | Central | 11 |
| 2 | Eastern | 7 |
| 3 | North Central | 11 |
| 4 | Northern | 8 |
| 5 | Rathnapura | 9 |
| 6 | Southern 1 | 13 |
| 7 | Southern 2 | 7 |
| 8 | Southern 3 | 5 |
| 9 | Upper Western | 11 |
| 10 | Uva | 9 |
| 11 | Wayamba 1 | 11 |
| 12 | Wayamba 2 | 9 |
| 13 | Western 1 | 8 |
| 14 | Western 2 | 9 |
| 15 | Western 3 | 8 |
| 16 | Western 4 | 7 |

## Matched by reviewed spelling

| Code | Official name | Existing row |
|---|---|---|
| 414 | Katugasthota | BR055 Katugastota |
| 161 | Kanthale | BR092 Kantale |
| 101 | Nelliadi | BR086 Nelliady |
| 24 | Vavunia | BR084 Vavuniya |
| 51 | Awissawella | BR003 Avissawella |
| 84 | Mathugama | BR030 Matugama |
| 90 | Dikwella | BR073 Dickwella |
| 165 | Dehiwela | BR009 Dehiwala |
| 114 | Kadawata | BR018 Kadawatha |

## Newly added branches

Kandy City Branch (173, Central) · Kandy Main Branch (16, Central) · Pilimathalawa (171, Central) · Rikillagaskada (88, Central) · Samanthurai (228, Eastern) · Aralaganvila (407, North Central) · Bakamoona (406, North Central) · Dehiattakandiya (186, North Central) · Horowpathana Branch (203, North Central) · Kaduruwela (96, North Central) · Padawi Parakramapura (408, North Central) · Chankani (191, Northern) · Pallebedda (411, Rathnapura) · Neluwa (413, Southern 1) · Talgaswela (74, Southern 1) · Udugama (78, Southern 1) · Hakmana Branch (189, Southern 2) · Kamburupitiya (117, Southern 2) · Kochchikade (184, Upper Western) · Kurunegala City branch (138, Wayamba 1) · Kurunegala Main Branch (20, Wayamba 1) · Malsiripura (102, Wayamba 1) · Polgahawela (430, Wayamba 1) · Rideegama (428, Wayamba 1) · Anamaduwa (44, Wayamba 2) · Galewela (39, Wayamba 2) · Maho (429, Wayamba 2) · City Office (11, Western 1) · Kirulapane (156, Western 1) · Pitakotte (162, Western 1) · Colombo Metro 01 (353, Western 2) · Colombo Metro 02 (140, Western 2) · Colombo Metro 03 (141, Western 2) · Colombo Metro 04 (147, Western 2) · Colombo Metro 06 (350, Western 2) · Colombo Metro 10 (354, Western 2) · Colombo Metro 11 (170, Western 2) · Athurugiriya (412, Western 3) · Kotahena (59, Western 4) · Kotikawatta (422, Western 4)

## Legacy references — need reconciliation

These rows are not in the official list but are still referenced. They are kept inactive (no code, no region): they never appear in selectors, filters, the map or totals, and the historical records that use them are unchanged.

| branch_id | Name | Referenced by | Note |
|---|---|---|---|

## Previous rows not carried over

Not in the official list and not referenced anywhere (removed): Beruwala, Divulapitiya, Grandpass, Hanwella, Katunayake, Kelaniya, Kollupitiya, Kotte, Mirigama, Padukka, Wellawatte, Kandy, Peradeniya, Kundasale, Akurana, Galagedara, Talawakelle, Rattota, Wattegama, Hikkaduwa, Karapitiya, Point Pedro, Valaichchenai, Eravur, Pottuvil, Kurunegala, Pannala, Dankotuwa, Polonnaruwa, Eppawala, Medirigiriya, Haputale, Passara, Buttala, Pelmadulla, Kuruwita, Deraniyagala, Godakawela.

## Branches without verified coordinates

Mapped with approximate test coordinates for the prototype; replace with verified coordinates before go-live:

- **Central**: Digana (172), Kandy City Branch (173), Kandy Main Branch (16), Pilimathalawa (171), Rikillagaskada (88)
- **Eastern**: Kanthale (161), Samanthurai (228)
- **North Central**: Aralaganvila (407), Bakamoona (406), Dehiattakandiya (186), Horowpathana Branch (203), Kaduruwela (96), Padawi Parakramapura (408), Tambuttegama (123)
- **Northern**: Chankani (191), Chavakachcheri (355), Nelliadi (101)
- **Rathnapura**: Kahawatta (94), Pallebedda (411)
- **Southern 1**: Bandaragama (121), Mathugama (84), Neluwa (413), Talgaswela (74), Udugama (78)
- **Southern 2**: Hakmana Branch (189), Kamburupitiya (117)
- **Southern 3**: —
- **Upper Western**: Kochchikade (184)
- **Uva**: Bibile (136)
- **Wayamba 1**: Kurunegala City branch (138), Kurunegala Main Branch (20), Malsiripura (102), Mawathagama (415), Polgahawela (430), Rambukkana (426), Rideegama (428)
- **Wayamba 2**: Anamaduwa (44), Galewela (39), Maho (429), Wariyapola (82)
- **Western 1**: City Office (11), Kirulapane (156), Pitakotte (162)
- **Western 2**: Colombo Metro 01 (353), Colombo Metro 02 (140), Colombo Metro 03 (141), Colombo Metro 04 (147), Colombo Metro 06 (350), Colombo Metro 10 (354), Colombo Metro 11 (170)
- **Western 3**: Athurugiriya (412), Ingiriya (423)
- **Western 4**: Kotahena (59), Kotikawatta (422)
