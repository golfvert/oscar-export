# WSI node allocation

How each station is allocated to one WIGOS Node centre-id in
`wigos_nodes_wsi.yml`. Several of these rules are **choices**, not something
derived from OSCAR/Surface: they are written down here so they can be reviewed
and changed.

## Principle: one station, one centre-id

The file is used to check whether metadata identified by WSI X, received from
centre-id Y, is valid.
Each station is allocated to one centre-id.

- **The primary WSI is the one used.** A station may have several WSIs: its
  primary WSI (the first) and secondary WSIs. The station's centre-id is
  decided on its primary WSI; its secondary WSIs are ignored.
- **Caveat, issuers:** the secondary WSIs are also considered for the issuer
  rules. A secondary WSI that matches a GAW rule makes the station a GAW
  station, allocated to `int-wmo-gaw-wigos` (see
  [Definition of a GAW station](#definition-of-a-gaw-station)). The same
  holds for the Scripps and OceanOPS rules (no such station today).

Once a day, oscar-export harvests OSCAR/Surface and generates
`wigos_nodes_wsi.yml`. Before publishing the file, it checks each station of
the harvest: metadata identified by the station's WSI must be valid when it
comes from the station's centre-id, and invalid when it comes from any other
centre-id. For example, metadata identified by `0-604-1-16483404`
(MARCAPOMACOCHA) must be valid from `int-wmo-gaw-wigos` and invalid from
`pe-senamhi-wigos`. If any station fails this check, the file is not published
to GitHub and Codeberg.

## Order of precedence

For each station, the first rule that applies wins:

1. **Override**: a line of `reference/WSI_Node_Overrides.csv` matches the WSI.
2. **Issuer**: one WSI of the station, primary first, then secondary,
   matches an issuer rule. The rules are tried in this order, the first one
   matched wins:
   1. the WSI is in the Scripps list: `us-ucsd-scripps-ldl-wigos`;
   2. the WSI has an issuer 22000 to 22009: `org-oceanops-wigos`;
   3. a GAW rule: `int-wmo-gaw-wigos`.

   See [Scripps and OceanOPS stations](#scripps-and-oceanops-stations) and
   [Definition of a GAW station](#definition-of-a-gaw-station).
3. **Territory**: the station's territory in OSCAR/Surface has a centre-id in
   `reference/Countries_WIGOS_Nodes.csv`.

A station to which no rule applies is in no node (for example a territory with
an empty centre-id).

## Scripps and OceanOPS stations

The issuers 22000 to 22009 (`0-22000-…` to `0-22009-…`, marine stations:
drifters, floats, ships…) are shared between two issuer nodes. This is a
**choice**, built into the code (`ISSUER_RULES`, `ISSUER_LISTS` and
`ISSUER_ACCEPT` in `oscar_export/wigos.py`).

> - **`scripps`, centre-id `us-ucsd-scripps-ldl-wigos`** (Scripps Institution of
>   Oceanography): exactly the WSIs of the Scripps list, nothing else.
> - **`oceanops`, centre-id `org-oceanops-wigos`** (OceanOPS): every other WSI
>   of the issuers 22000 to 22009.

**The Scripps list** comes from the OceanOPS API, read at every run:

```
https://www.ocean-ops.org/api/data/wigos/scripps/wigos-ids
```

It answers in JSON: `centreId` (`us-ucsd-scripps-ldl`), `updatedAt`, `count`
and `wigosIds`, the list of WSIs. On 17 December 2026 it held 8,316 WSIs, all
of issuer 22000.

- The answer is checked: `wigosIds` is a list that is not empty, `count` is
  its length, every WSI has an issuer 22000 to 22009, and `centreId` is
  given.
- A good answer is saved to `reference/Scripps_WSIs.json` when the list or
  the centre-id changed. If the API fails or its answer is bad, the run uses
  that saved copy, and says so in the report. A new mapping folder starts from
  the copy built into oscar-export.
- The list is used as it is: its WSIs are accepted by `us-ucsd-scripps-ldl-wigos`
  whether OSCAR/Surface has the station or not (2,770 of the 8,316 were not
  in the harvest).
- The node's centre-id is the one of `reference/Issuer_Name_Mapping.csv`,
  `us-ucsd-scripps-ldl-wigos`: the API's `centreId` is the WIS2 centre-id, and
  the WIGOS node is that centre-id followed by `-wigos`. Section "10. Issuer
  nodes" of the report shows both, and flags a centre-id that is not the API's
  `centreId` followed by `-wigos`.

In `wigos_nodes_wsi.yml`:

- `us-ucsd-scripps-ldl-wigos` has no catch-all: its `accept` patterns are the exact
  list. A new Scripps station goes to `org-oceanops-wigos` until the API
  lists it.
- `org-oceanops-wigos` accepts `^0-2200[0-9]-.*$`, so its new stations are
  valid at once, and its `reject` patterns are the Scripps list.
- These lists are long, so they are cut into several regexes of at most 256
  characters each, like every long regex (see
  [Accept and reject](#accept-and-reject)).

On the harvest of 16 December 2026: 5,546 stations go to `us-ucsd-scripps-ldl-wigos`
and 28,322 to `org-oceanops-wigos`. No station with a 2200x WSI has a
secondary WSI, no station of another issuer has a 2200x secondary WSI, and no
2200x WSI matches a GAW rule.

## Definition of a GAW station

The issuer node `gaw` (WMO Global Atmosphere Watch, centre-id
`int-wmo-gaw-wigos`) gets every **GAW station**. This definition is a
**choice**, built into the code (`ISSUER_RULES` in `oscar_export/wigos.py`);
it is not read from OSCAR/Surface.

A WSI is `0-<issuer>-<issue number>-<local id>`. A station has one primary
WSI (the first in the `gml:identifier` of its `wmdr:ObservingFacility`, also
the name of its file in the harvest) and possibly secondary WSIs (the next
ones, comma separated).

> **As soon as one WSI of a station, primary or secondary, matches a GAW
> rule, the station is a GAW station.**
>
> **The GAW rules:**
>
> 1. **issuer 20008**: `0-20008-<issue number>-<local id>`
>    (regex `^0-20008-`);
> 2. **3-letter local ID under a country code, issue number 0**:
>    `0-<country code>-0-<3 letters>` (regex `^0-\d{1,3}-0-[A-Za-z]{3}$`).
>
> **A GAW station is allocated to `int-wmo-gaw-wigos`**, not to the node of
> its territory.

Details:

- **Issuer 20008**: only the issuer position counts. In `0-578-20008-1234`,
  20008 is an issue number of Norway (578): it matches no GAW rule.
- **3-letter local ID**: the GAW station ID form (as in
  `0-20008-0-<3 letters>`), registered under a country code.
  - any country code, whatever its number of digits (`0-70-0-Rat`,
    `0-840-0-CAR`);
  - letters in any case (`Rat`);
  - exactly 3 letters (`0-840-0-ABCD` matches no GAW rule);
  - issue number 0 only: **a WSI with any other issue number never matches
    this rule**. 200 stations have a 3-letter local ID with another
    issue number, almost all non-GAW networks whose IDs are 3-letter
    abbreviations: Canadian provincial and utility networks (`0-124-21001-ABL`,
    `0-124-15006-ALU`, …) and weather stations of the National Observatory of
    Athens (`0-300-1-kos`, `0-300-1-kea`, …). See
    `analysis/Analysis_of_20008_WSIs.md`.
- **Not used**: the programme of the station's observations. `0-70-0-Rat`
  (Bosnia and Herzegovina) is a GAW station although OSCAR lists only
  GOSGeneral for it; MARCAPOMACOCHA (Peru) is a GAW station although most of
  its observations are GBON.
- Changing the definition, or adding another issuer, is a code change.
  GAW rules come after the Scripps and OceanOPS rules; they do not overlap.
- **Exceptions**: a station can be given another centre-id by an override
  (see [Overrides](#overrides)). Today, 3 GAW stations with a non-zero issue
  number are allocated to `int-wmo-gaw-wigos` this way (below).

`reference/Issuer_Name_Mapping.csv` gives the issuer's centre-id:

```
issuer,wis2_node_wigos,node_source,alternate
gaw,int-wmo-gaw-wigos,,
scripps,us-ucsd-scripps-ldl-wigos,OceanOPS API,
oceanops,org-oceanops-wigos,,
```

Example, MARCAPOMACOCHA (Peru), a GAW station through a secondary WSI:

| WSI | Role | Matches a GAW rule | Centre-id |
|---|---|---|---|
| `0-604-1-16483404` | primary | no | `int-wmo-gaw-wigos` |
| `0-20008-0-MPO` | secondary | yes (issuer 20008) | `int-wmo-gaw-wigos` |
| `0-604-1-84618` | secondary | no | `int-wmo-gaw-wigos` |

### GAW stations as of 14 December 2026

Harvest `oscar-surface-wmdr-20261214T132919Z.zip`: **1,096 GAW stations** by the
definition, and 3 WSIs allocated to GAW by exception.

| How | Stations |
|---|---|
| primary WSI of issuer 20008 | 1,046 |
| secondary WSI of issuer 20008 (primary of another issuer) | 7 |
| no WSI of issuer 20008: 3-letter local ID under a country code | 43 |

All the stations that are not GAW stations through a primary WSI of issuer
20008 are listed below. The daily report, `results/wsi_harvest_report.md`,
lists the current ones in section "10. Issuer nodes", and the exceptions, if
any, in section "11. Overrides".

#### Issuer 20008 as secondary WSI only (7)

| Primary WSI | Secondary WSIs | Station | Territory |
|---|---|---|---|
| `0-20000-0-11343` | `0-20008-0-SNB` | SONNBLICK Observatory | AUT |
| `0-32-0-0087939AUTO` | `0-20008-0-USH`, `0-32-0-87939` | VAG Ushuaia | ARG |
| `0-348-4-16307` | `0-20008-0-HUN` | Hegyhátsál háttérszennyettség-mérő állomás | HUN |
| `0-348-4-46316` | `0-20008-0-KPS` | Kecskemét K-puszta háttérszennyettség-mérő állomás | HUN |
| `0-554-0-89665` | `0-20008-0-SBS` | Scott Base | NZL |
| `0-554-0-89668` | `0-20008-0-ARH` | Arrival Heights | NZL |
| `0-604-1-16483404` | `0-20008-0-MPO`, `0-604-1-84618` | MARCAPOMACOCHA | PER |

#### Exceptions, in `reference/WSI_Node_Overrides.csv` (3)

GAW stations whose WSI has a non-zero issue number, so that the definition
does not catch them:

| WSI | Station | Territory | Programmes | Moved from |
|---|---|---|---|---|
| `0-276-1-TOB` | Taunus Observatory | DEU | GAWregional | `de-dwd-wigos` |
| `0-360-3-LLD` | Lore Lindu Bariri GAW | IDN | GAWregional | `id-bmkg-wigos` |
| `0-578-20008-TRL` | Trollhaugen | NOR | GAWglobal | `no-met-wigos` |

An override moves a WSI, not a station: these stations stay in
`results/wsi_territory.csv`, but their WSI is accepted only by
`int-wmo-gaw-wigos`.

#### No WSI of issuer 20008: `0-<country code>-0-<3 letters>` (43)

| WSI | Station | Territory | Secondary WSIs |
|---|---|---|---|
| `0-70-0-Rat` | RAT | BIH |  |
| `0-196-0-LIM` | Cyprus Atmospheric Research Observatory - Limassol | CYP |  |
| `0-246-0-PUI` | Puijo | FIN |  |
| `0-250-0-OPE` | Observatoire Pérenne de l'Environnement | FRA |  |
| `0-250-0-SAC` | Saclay | FRA |  |
| `0-276-0-HEL` | Helgoland | DEU |  |
| `0-300-0-AKY` | PANGEA-ReACT | GRC |  |
| `0-372-0-CRP` | Carnsore Point | IRL |  |
| `0-372-0-VTI` | Valentia Island | IRL |  |
| `0-380-0-MDN` | Madonie - Piano Battaglia | ITA |  |
| `0-380-0-MRG` | Col Margherita | ITA |  |
| `0-410-0-ULD` | Ulleungdo | KOR | `0-410-47-115` |
| `0-417-0-CPA` | Cholpon-Ata | KGZ |  |
| `0-528-0-LUT` | Lutjewad | NLD |  |
| `0-554-0-MGK` | Maunga Kākaramea | NZL |  |
| `0-554-0-SOO` | Southern Ocean Ship of Opportunity | NZL |  |
| `0-586-0-GLT` | Gilgit | PAK |  |
| `0-616-0-KAS` | Kasprowy Wierch | POL |  |
| `0-756-0-BIA` | BIASCA | CHE |  |
| `0-840-0-ACG` | Alaska Coast Guard | USA |  |
| `0-840-0-AFO` | Africa Aircraft Flights of Opportunity | USA |  |
| `0-840-0-BGI` | Bradgate, Iowa | USA |  |
| `0-840-0-BNE` | Beaver Crossing, Nebraska | USA |  |
| `0-840-0-CAO` | Colorado Atmospheric Observatory | USA |  |
| `0-840-0-CAR` | Briggsdale, Colorado | USA |  |
| `0-840-0-CMA` | Offshore Cape May, New Jersey | USA |  |
| `0-840-0-CRV` | Carbon in Arctic Reservoirs Vulnerability Expt | USA |  |
| `0-840-0-DND` | Dahlen, North Dakota | USA |  |
| `0-840-0-FWI` | Fairchild, Wisconsin | USA |  |
| `0-840-0-GAP` | NOAA GHG Aircraft Profile Survey | USA |  |
| `0-840-0-HIL` | Homer, Illinois | USA |  |
| `0-840-0-LEW` | Lewisburg, Pennsylvania | USA |  |
| `0-840-0-MSH` | Mashpee, Massachusetts | USA |  |
| `0-840-0-MVY` | Marthas Vineyard, Massachusetts | USA |  |
| `0-840-0-NHA` | Offshore Portsmouth, New Hampshire | USA |  |
| `0-840-0-OIL` | Oglesby, Illinois | USA |  |
| `0-840-0-PSM` | Point Six Mountain, Montana | USA |  |
| `0-840-0-SCA` | Offshore Charleston, South Carolina | USA |  |
| `0-840-0-SCT` | Beech Island, South Carolina | USA |  |
| `0-840-0-STR` | Sutro Tower, San Francisco, California | USA |  |
| `0-840-0-TGC` | Offshore Corpus Christi, Texas | USA |  |
| `0-840-0-TMD` | Thurmont, Maryland | USA |  |
| `0-840-0-WGC` | Walnut Grove, California | USA |  |

### Effect on the files

- GAW stations are in `results/wsi_issuer.csv`
  (`wigos_id_tx,issuer,secondary_1,…`), and **not** in
  `results/wsi_territory.csv`. Each station is in exactly one of the two.
- The issuer node has `territory: null` in `wigos_nodes_wsi.yml`.
- A non-country issuer prefix used by no territory station gets a catch-all
  (`^0-20008-0-.*$`), so new GAW stations are valid at once. The other WSIs
  of GAW stations (`0-840-0-CAR`, …) are listed exactly; a new one is added
  at the next daily harvest.
- A territory whose stations are all GAW stations keeps its node, with only
  the catch-all of its own country code (Taiwan: `^0-158-.*$`), so that its
  future stations are valid. Not when a station of another territory uses
  that code.

## Territory rule

Unchanged from before: the station's current territory in OSCAR/Surface
(`wmdr:territoryName`) gives its node through
`reference/Countries_WIGOS_Nodes.csv`. Only the **primary** WSI is used for the
territory nodes. Secondary WSIs of territory stations are listed in
`results/wsi_territory.csv` for information, but are not in
`wigos_nodes_wsi.yml`.

### WSIs of issuer 20000

A territory node accepts a WSI of issuer 20000 (`0-20000-<issue number>-<local id>`)
**only if it is the primary WSI of an existing station of that territory**. There is no
catch-all and no range for issuer 20000: the patterns are the exact list of
the stations in the harvest.

```yaml
ae-ncm-wigos:
  territory: 'are'
  wsi-patterns:
    accept:
      - '^0-20000-0-41(?:1(?:84|9[46])|2(?:00|18|26))$'
```

This pattern accepts exactly `0-20000-0-41184`, `41194`, `41196`, `41200`,
`41218` and `41226`, the six stations of the United Arab Emirates. The patterns
are written compactly, but they never accept more than the list:
`1[0-9]` is written only when all ten stations exist. A WSI of issuer 20000
that is not in the harvest is accepted by no node, even if it falls in the
block of numbers of a territory.

## Accept and reject

Each node has:

```yaml
pe-senamhi-wigos:
  territory: 'per'
  wsi-patterns:
    accept:
      - '^0-604-1-.*$'
    reject:
      - '^0-604-1-(?:16483404|84618)$'
```

**A node accepts a WSI when one of its `accept` patterns matches it and none of
its `reject` patterns does.** All patterns are anchored regular expressions
(`^…$`).

`reject` is written only when needed: when a node's `accept` patterns (often a
catch-all such as `^0-604-1-.*$`) match a WSI that belongs to another node
through the issuer rule or an override. This keeps the catch-alls, so that new
national stations stay valid at once, while the stations taken by another node
are excluded by name (grouped in one regex per prefix, like the exact lists of
`accept`).

No regex built by oscar-export is longer than 256 characters. A longer one (an
exact list of WSIs, or a combined list of issue numbers) is cut: the items are
sorted and cut into consecutive runs, each as long as fits, one regex per run.
On the harvest of 16 December 2026 this gives 807 regexes instead of 652; the
longest lists are the Scripps list (42 regexes, in `accept` of
`us-ucsd-scripps-ldl-wigos` and `reject` of `org-oceanops-wigos`) and the stations of
issuer 20000 of Russia (18 regexes). The lines of
`reference/WSI_Node_Overrides.csv` are used as they are.

## Overrides

`reference/WSI_Node_Overrides.csv` forces a WSI, or a pattern of WSIs, to one
centre-id. It is maintained by hand and wins over every other rule.

```
wsi_pattern,wis2_node_wigos,reason,source,date
^0-276-1-TOB$,int-wmo-gaw-wigos,Taunus Observatory: GAWregional station with issue number 1,maintainer decision,2026-12-14
^0-360-3-LLD$,int-wmo-gaw-wigos,Lore Lindu Bariri: GAWregional station with issue number 3,maintainer decision,2026-12-14
^0-578-20008-TRL$,int-wmo-gaw-wigos,Trollhaugen: GAWglobal station with issue number 20008,maintainer decision,2026-12-14
```

| Column | Content |
|---|---|
| `wsi_pattern` | anchored regex (`^…$`); one WSI is `^<WSI>$`. In double quotes if it holds a comma (`{2,3}`) |
| `wis2_node_wigos` | a centre-id of `Countries_WIGOS_Nodes.csv` or `Issuer_Name_Mapping.csv` |
| `reason` | why (required) |
| `source` | who asked, or where it comes from (required) |
| `date` | when the line was added |

oscar-export stops and publishes nothing when a line is not anchored, is not a
valid regex, names an unknown centre-id, or when two lines force the same WSI
to different centre-ids.

Each override is added to the `accept` patterns of its centre-id, and to the
`reject` patterns of every other node that would accept one of the WSIs it
matches. Override patterns apply to every known WSI, primary or secondary.

Section "11. Overrides" of `wsi_harvest_report.md` lists each line, the number
of WSIs it matches and the WSIs it moved from another node. A line matching no
known WSI is flagged. A broad pattern silently wins over other territories:
check that list after adding one.
