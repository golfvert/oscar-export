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

50 primary WSIs have the form `0-NNN-N-XXX`: a 3-digit country code, a 1-digit
issue number and a 3-letter local ID. 45 use capitals, 5 lower case.

| Country code | Count | WSIs |
|---|---|---|
| 840 | 24 | `0-840-0-` ACG, AFO, BGI, BNE, CAO, CAR, CMA, CRV, DND, FWI, GAP, HIL, LEW, MSH, MVY, NHA, OIL, PSM, SCA, SCT, STR, TGC, TMD, WGC |
| 300 | 6 | `0-300-0-AKY`; `0-300-1-` ios, kea, kos, rio, ska (lower case) |
| 250 | 2 | `0-250-0-OPE`, `0-250-0-SAC` |
| 276 | 2 | `0-276-0-HEL`, `0-276-1-TOB` |
| 372 | 2 | `0-372-0-CRP`, `0-372-0-VTI` |
| 380 | 2 | `0-380-0-MDN`, `0-380-0-MRG` |
| 554 | 2 | `0-554-0-MGK`, `0-554-0-SOO` |
| 196, 246, 360, 388, 410, 417, 528, 586, 616, 756 | 1 each | `0-196-0-LIM`, `0-246-0-PUI`, `0-360-3-LLD`, `0-388-1-AWS`, `0-410-0-ULD`, `0-417-0-CPA`, `0-528-0-LUT`, `0-586-0-GLT`, `0-616-0-KAS`, `0-756-0-BIA` |

No secondary WSI has this form. `0-410-0-ULD` (Ulleungdo, KOR) has the
secondary WSI `0-410-47-115`.

## Method

- File names of the zip, without `.xml`, give the primary WSIs.
- Secondary WSIs: the comma-separated list in the first `gml:identifier` of
  `wmdr:ObservingFacility`, without its first element.
- Patterns: `^0-20008-`, `^0-20008-0-[A-Z]{3}$`, `^0-[0-9]{3}-[0-9]-[A-Za-z]{3}$`.
