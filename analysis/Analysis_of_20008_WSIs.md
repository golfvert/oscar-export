# Analysis of 20008 WSIs

WIGOS Station Identifiers (WSIs) of issuer `20008` in OSCAR/Surface, as
primary and as secondary identifiers.

## Source

- Harvest `oscar-surface-wmdr-20261214T132919Z.zip` (14 December 2026, 13:29
  UTC): every live OSCAR/Surface record over OAI-PMH (`ListRecords`, WMDR
  2017), deleted records excluded.
- 62,468 records, one XML file each, named after the station's primary WSI.

## Where the WSIs are in a record

A station's WSIs are all in the `gml:identifier` of its
`wmdr:ObservingFacility`, separated by commas. The same list is repeated in the
`codeSpace` attribute. The first one is the primary WSI, and gives the file
name; the others are secondary WSIs. Example (`0-348-4-16307`):

```xml
<gml:identifier codeSpace="0-348-4-16307,0-20008-0-HUN">0-348-4-16307,0-20008-0-HUN</gml:identifier>
```

2,654 records have at least one secondary WSI.

## Primary WSIs of issuer 20008

- **1,046** records have a primary WSI starting with `0-20008-`.
- All of them use issue number `0`: there is no `0-20008-1-…` or other issue
  number.
- **1,045** have the form `0-20008-0-XXX`, `XXX` being 3 capital letters.
- **1** does not: `0-20008-0-Olly` (White Sands Olly Site, territory USA). Its
  local ID has 4 letters, in mixed case.

## Secondary WSIs of issuer 20008

8 records have a secondary WSI starting with `0-20008-`. All use issue number
`0` and a 3-capital-letter local ID.

| Secondary WSI | Primary WSI | Station | Territory |
|---|---|---|---|
| `0-20008-0-ARH` | `0-554-0-89668` | Arrival Heights | NZL |
| `0-20008-0-FIK` | `0-20008-0-FKL` | Finokalia | GRC |
| `0-20008-0-HUN` | `0-348-4-16307` | Hegyhátsál háttérszennyettség-mérő állomás | HUN |
| `0-20008-0-KPS` | `0-348-4-46316` | Kecskemét K-puszta háttérszennyettség-mérő állomás | HUN |
| `0-20008-0-MPO` | `0-604-1-16483404` | MARCAPOMACOCHA | PER |
| `0-20008-0-SBS` | `0-554-0-89665` | Scott Base | NZL |
| `0-20008-0-SNB` | `0-20000-0-11343` | SONNBLICK Observatory | AUT |
| `0-20008-0-USH` | `0-32-0-0087939AUTO` | VAG Ushuaia | ARG |

- `0-32-0-0087939AUTO` and `0-604-1-16483404` have a second secondary WSI:
  `0-32-0-87939` and `0-604-1-84618`.
- None of these 8 secondary WSIs is the primary WSI of another record.
- `0-20008-0-FKL` is the only record with a 20008 WSI as both primary and
  secondary.

20008 WSIs also appear in free text, which is not an identifier: the
descriptions of Arosa (`0-20008-0-ARO`) and Davos (`0-20008-0-DAV`) refer to
each other, as the ozone observations moved from one to the other.

## Records with a 20008 WSI, primary or secondary

| | Records |
|---|---|
| Primary WSI starting with `0-20008-` | 1,046 |
| Secondary WSI starting with `0-20008-` | 8 |
| Both | 1 |
| **Total** | **1,053** |

## Same local ID form under a country code

Form `0-<country code>-<issue number>-<3 letters>`: a country code of 1 to 3
digits, any issue number, a local ID of exactly 3 letters in any case
(regex `^0-\d{1,3}-\d+-[A-Za-z]{3}$`). For each station: its operating
organisation, and whether OSCAR lists a GAW programme (`GAW…`) for one of its
observations.

**243 stations** have a primary WSI of this form. No secondary WSI has it.

| Prefix | Territory | Stations | GAW programme listed | Organisation | Examples |
|---|---|---|---|---|---|
| `0-124-21001-` | CAN | 126 | 0 | Ministry of Natural Resources (Ontario) | ABL Abitibi Lake, ANA Anaconda, APK Algonquin Park |
| `0-124-10001-` | CAN | 25 | 0 | Natural Resources Canada (magnetic observatories) | ALE Alert, BLC Baker Lake, BRD Brandon |
| `0-840-0-` | USA | 24 | 0 (NOAAGML) | NOAA Global Monitoring Laboratory | ACG, AFO, BGI, BNE, CAO, CAR, CMA, CRV, DND, FWI, GAP, HIL, LEW, MSH, MVY, NHA, OIL, PSM, SCA, SCT, STR, TGC, TMD, WGC |
| `0-124-15006-` | CAN | 19 | 0 | British Columbia Hydro and Power Authority | ALU Alouette Lake Forebay, ASH Elsie Lake Forebay, BCK Bear Creek Reservoir |
| `0-124-27501-` | CAN | 19 | 19 (GAWnonAffiliated) | Government of Yukon Wildland Fire | ANT Antimony Creek, BAR Barlow, BCT Beaver Creek Town |
| `0-300-1-` | GRC | 5 | 0 | National Observatory of Athens | ios, kea, kos, rio, ska (lower case) |
| `0-<country code>-0-` | 16 territories | 19 | 14 | GAW research institutes and weather services | see below |
| other issue numbers | 6 territories | 6 | 3 | | see below |

Issue number 0, besides USA (19 stations):

| WSI | Station | Territory | Programmes |
|---|---|---|---|
| `0-70-0-Rat` | RAT | BIH | GOSGeneral |
| `0-196-0-LIM` | Cyprus Atmospheric Research Observatory | CYP | AERONET, EARLINET |
| `0-246-0-PUI` | Puijo | FIN | GAWnonAffiliated, ICOS |
| `0-250-0-OPE` | Observatoire Pérenne de l'Environnement | FRA | GAWregional, ICOS |
| `0-250-0-SAC` | Saclay | FRA | ICOS |
| `0-276-0-HEL` | Helgoland | DEU | GAWregional, ICOS |
| `0-300-0-AKY` | PANGEA-ReACT | GRC | AERONET, EARLINET, GALION, GAWregional |
| `0-372-0-CRP` | Carnsore Point | IRL | ICOS |
| `0-372-0-VTI` | Valentia Island | IRL | GAWregional, ICOS |
| `0-380-0-MDN` | Madonie - Piano Battaglia | ITA | GAWregional |
| `0-380-0-MRG` | Col Margherita | ITA | GAWregional |
| `0-410-0-ULD` | Ulleungdo (secondary `0-410-47-115`) | KOR | GAWregional |
| `0-417-0-CPA` | Cholpon-Ata | KGZ | GAWregional |
| `0-528-0-LUT` | Lutjewad | NLD | GAWregional, ICOS |
| `0-554-0-MGK` | Maunga Kākaramea | NZL | GAWregional |
| `0-554-0-SOO` | Southern Ocean Ship of Opportunity | NZL | GAWregional |
| `0-586-0-GLT` | Gilgit | PAK | GAWregional |
| `0-616-0-KAS` | Kasprowy Wierch | POL | GAWregional |
| `0-756-0-BIA` | BIASCA | CHE | GBON, GOSGeneral, ceilometers |

Other issue numbers, besides Canada and Greece:

| WSI | Station | Territory | Programmes |
|---|---|---|---|
| `0-203-10-LNG` | Lanzhot grassland | CZE | nonAffiliated |
| `0-276-1-TOB` | Taunus Observatory | DEU | GAWregional |
| `0-360-3-LLD` | Lore Lindu Bariri GAW | IDN | GAWregional |
| `0-388-1-AWS` | Bull Head | JAM | nonAffiliated |
| `0-578-20008-TRL` | Trollhaugen | NOR | GAWglobal |
| `0-642-2010-CLJ` | CLUJ_UBB | ROU | AERONET, EARLINET |

Findings:

- **Issue number 0** (43 stations, including USA): mostly GAW stations: GAW
  research institutes, NOAA Global Monitoring Laboratory, a GAW programme for
  most non-US ones.
- **Other issue numbers** (200 stations): mostly not GAW. 189 are Canadian
  provincial or utility networks (Ontario, British Columbia Hydro, magnetic
  observatories, Yukon fire weather) and 5 are NOA weather stations in
  Greece, whose local IDs happen to be 3 letters long: an abbreviation
  (`ABL`) or a short place name (`kos`, `ios`). The 19 Yukon fire weather
  stations list "GAWnonAffiliated", a GAW programme value that does not make
  them GAW stations.
- A few stations with another issue number are GAW stations: `0-276-1-TOB`,
  `0-360-3-LLD`, `0-578-20008-TRL` (20008 as issue number of Norway).
- A rule on `0-<country code>-<any issue>-<3 letters>` would therefore move
  about 200 non-GAW stations to GAW; the rule on issue number 0 moves few
  stations wrongly. Either way, exceptions are needed.

## Method

- File names of the zip, without `.xml`, give the primary WSIs.
- Secondary WSIs: the comma-separated list in the first `gml:identifier` of
  `wmdr:ObservingFacility`, without its first element.
- Patterns: `^0-20008-`, `^0-20008-0-[A-Z]{3}$`, `^0-\d{1,3}-\d+-[A-Za-z]{3}$`; programmes: the
  `ProgramAffiliation` values of the record; organisation: the
  `gmd:organisationName` values, without the one present in every record.
