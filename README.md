# oscar-export

This repository holds two things:

- **[Part 1, the tool](#part-1-the-tool)**: a container that harvests all
  OSCAR/Surface WMDR records once a day, writes them as one zip, announces it
  with a WIS2 Notification Message (WNM), and builds the WIGOS node files.
- **[Part 2, the data](#part-2-the-data-in-wsi_mapping)**: the `wsi_mapping/` folder, which
  the tool updates after every harvest: which WIGOS node each station (WSI)
  belongs to, and where to download the newest zip.

---

# Part 1: the tool

## What it does

Once a day (and at start-up):

1. Harvests every OSCAR/Surface record over OAI-PMH and writes them, one XML
   file per station, into `DATA_DIR/oscar-surface-wmdr-<UTC time>.zip`.
2. If the harvest is complete, builds the WNM for that zip and publishes it on
   `origin/a/wis2/<CENTRE_ID>/metadata`, linking to `BASE_URL/<zip name>`.
3. From the same records, writes the WSI mapping files in `WSI_MAPPING_DIR`.
4. Commits them to `wsi_mapping/` in a GitHub repository, a Codeberg
   repository, or both (each one if its `*_REPO` is set).

Each step after the harvest is independent: if the WNM publication fails, the
WIGOS files are still written and pushed.

## Build and push

```sh
IMAGE=registry.example.org/oscar-export TAG=1.0.0 ./build.sh          # local build
IMAGE=registry.example.org/oscar-export TAG=1.0.0 PUSH=1 ./build.sh   # amd64 + arm64, pushed
```

- `IMAGE` and `TAG` are required; the image is also tagged `:latest`.
- `PUSH=1` needs `docker login` to the registry. It builds `PLATFORMS`
  (default `linux/amd64,linux/arm64`) with a dedicated buildx builder
  (`BUILDER`, default `oscar-export-builder`), created on first use; the
  default builder is not changed.

## Deploy

The container has no web server. It writes the zips in `/log`; mount a host
folder there and serve that folder with any web server. The only requirement:
`BASE_URL/<zip name>` must be reachable by whoever receives the WNM.

`docker-compose.yml` is an example:

1. Set `CENTRE_ID`, `BASE_URL`, the MQTT broker and credentials, and
   `GITHUB_REPO` / `GITHUB_TOKEN` and/or `CODEBERG_REPO` / `CODEBERG_TOKEN`
   (remove what you do not use).
2. Make the host folder writable by the container user (uid 1000), or set
   `user:` in the compose file to a user that can write there.
3. `docker compose up -d`.

Keep the real passwords and token out of git, e.g. in a `.env` file next to
the compose file (`- GITHUB_TOKEN=${GITHUB_TOKEN}`); `.env` is in `.gitignore`.

In `/log`, only `oscar-surface-wmdr-*.zip` files (and `.zip.part` while being
written) and the `/log/wsi_mapping` folder are created or deleted.

### Repository tokens

- **GitHub**: a fine-grained token (Settings → Developer settings → Personal
  access tokens → Fine-grained tokens), with access to the target repository
  only and **Contents: Read and write**.
- **Codeberg**: an access token (Settings → Applications → Access tokens) with
  **repository: Read and write**.

The repository and its branch must exist (create it with a README). When a
token expires, its push fails with a `401` in the log; the other push and the
next harvest are not affected.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `CENTRE_ID` | **required** | WIS2 centre id; the WNM topic is `origin/a/wis2/<CENTRE_ID>/metadata` |
| `BASE_URL` | **required** | public URL of `DATA_DIR`; WNM `href` = `BASE_URL/<zip name>` |
| `METADATA_ID` | `urn:wmo:md:<CENTRE_ID>:oscar-surface-wmdr` | WNM `metadata_id` |
| `DATA_ID_PREFIX` | `<CENTRE_ID>/metadata` | WNM `data_id` = prefix + `/` + filename |
| `MQTT_PUBLISH` | `true` | publish the WNM; `false`: only log it and write `wnm_latest.json` |
| `MQTT_PUB_BROKER` | *(none: WNM not published)* | `mqtt://`, `mqtts://`, `ws://`, `wss://` |
| `MQTT_PUB_USERNAME` / `MQTT_PUB_PASSWORD` | | broker credentials |
| `OSCAR_ENV` | `prod` | `prod` (oscar.wmo.int) or `depl` (oscardepl.wmo.int) |
| `HARVEST_TIME` | `02:00` | daily run time, local time per `TZ` |
| `RUN_ON_START` | `true` | also harvest when the container starts |
| `KEEP_FILES` | `7` | zips kept; older ones deleted |
| `HTTP_TIMEOUT` / `HTTP_RETRIES` | `600` / `5` | per-page timeout (s) and retries |
| `DATA_DIR` | `/log` | where the zips are written |
| `WSI_MAPPING_DIR` | `<DATA_DIR>/wsi_mapping` | WSI mapping folder: reference files read from `reference/`, results written to `results/`; `off` to skip that step. Files of earlier versions (an existing `<DATA_DIR>/wigos` folder, files directly in `wsi_mapping/`) are moved on the first run |
| `GITHUB_REPO` | *(none: no push)* | `owner/name` of the GitHub repository the WSI mapping files are committed to |
| `GITHUB_TOKEN` | | token for that repository (see above) |
| `GITHUB_BRANCH` | `main` | branch (must exist) |
| `GITHUB_PATH` | `wsi_mapping` | folder in the repository |
| `CODEBERG_REPO` | *(none: no push)* | `owner/name` of the Codeberg repository the WSI mapping files are committed to |
| `CODEBERG_TOKEN` | | token for that repository (see above) |
| `CODEBERG_BRANCH` | `main` | branch (must exist) |
| `CODEBERG_PATH` | `wsi_mapping` | folder in the repository |
| `CODEBERG_URL` | `https://codeberg.org` | server; any Forgejo or Gitea server works |
| `LOG_LEVEL` | `INFO` | |
| `TZ` | UTC | time zone for logs and `HARVEST_TIME` |
| `MAX_PAGES` | | testing only: stop early (nothing is published) |

## How it works

- **Harvest**: full OAI-PMH harvest via pyoscar's `OSCARClient`, with its
  harvest loop replaced. pyoscar 0.10.0 fixes the pairing and termination
  bugs in `pyoscar-harvest-bugs.md`, but its loop still has no timeout,
  retry or OAI error check. Deleted records are skipped.
- **Zip**: written directly in `DATA_DIR` as `<name>.zip.part`, renamed when
  complete, so a partial file is never published. It also holds a
  `manifest.json` (identifier and datestamp of every file, harvest counts).
- **Complete harvest only**: the WNM, the WIGOS files and the pushes are
  made only if every entry OSCAR listed was received.
- **WNM**: published on MQTT if `MQTT_PUBLISH` is on, printed in the log, and
  written as `results/wnm_latest.json` in `WSI_MAPPING_DIR`. A failed publication is logged
  (3 attempts) and the run goes on.
- **WIGOS files**: the Scripps list is fetched from the OceanOPS API (the
  saved copy is used if the API fails); `wsi_territory.csv` and
  `wsi_issuer.csv` are written from the same records as the zip (WSI,
  territory, secondary WSIs); then
  `gen_wigos_yml.js` makes the YAML and the body of the report,
  `verify_wigos_yml.js` checks the YAML independently (Node.js, in the image),
  and `report.py` adds the Sources and Changes sections and a line to
  `runs.csv`.
- **Pushes**: one commit per run and per repository, through the GitHub and
  Forgejo APIs (no git in the image). The two pushes are independent: if one
  fails, the other still runs. Files that earlier versions published in
  `wigos/` or directly in `wsi_mapping/` are deleted from the repository by
  the first push. Only changed files are sent; nothing is pushed if the YAML
  check fails. A failed push is logged; the next harvest runs as usual.

## Code layout

| Path | Content |
|---|---|
| `oscar_export/harvest.py` | OAI-PMH harvest |
| `oscar_export/archive.py` | zip + manifest, territory and secondary WSIs of each record |
| `oscar_export/wnm.py` | WNM |
| `oscar_export/publish.py` | MQTT publication |
| `oscar_export/wigos.py` | folder layout, issuer rules, Scripps list from the OceanOPS API, `wsi_territory.csv` and `wsi_issuer.csv`, runs the two Node.js scripts |
| `oscar_export/report.py` | Sources and Changes sections of the report, `runs.csv` |
| `oscar_export/github.py` | commit to GitHub; which files, and which old ones to delete |
| `oscar_export/forgejo.py` | commit to Codeberg (Forgejo / Gitea) |
| `oscar_export/service.py` | container entry point (daily loop) |
| `oscar_export/cli.py` | one-shot command line |
| `oscar_export/wigos/` | Node.js scripts and the built-in reference files (see below) |
| `wsi_territory.py` | redo the WIGOS step from an unzipped harvest |
| `docs/` | [`wsi_node_allocation.md`](docs/wsi_node_allocation.md): how each WSI gets its centre-id, and the choices made |
| `tests/` | `pytest` tests |

Each run reads its reference files from `WSI_MAPPING_DIR/reference/`. A file
missing there is copied from the built-in one in `oscar_export/wigos/`, so a
new installation needs nothing; after that, edit the files in `reference/`
(no rebuild needed). To refresh `iso_codes.json`:
`node oscar_export/wigos/gen_iso_codes.js`.

## One-shot CLI (no container)

```sh
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/oscar-export -o output                # zip + output/wsi_mapping; WNM printed
.venv/bin/oscar-export -o output --publish      # also publish (MQTT_PUB_* env)
.venv/bin/oscar-export -o output --push-github  # also commit to GitHub (GITHUB_* env)
.venv/bin/oscar-export -o output --push-codeberg  # also commit to Codeberg (CODEBERG_* env)
.venv/bin/python -m pytest tests                # tests
```

To redo the WIGOS step from an unzipped harvest, without harvesting (no
`wnm_latest.json` then):

```sh
.venv/bin/python wsi_territory.py <xml_dir> <mapping_dir>
```

---

# Part 2: the data in `wsi_mapping/`

Updated after every complete harvest (once a day) by the container, in one
commit per repository named `WSI mapping from OSCAR harvest <zip name>: <N> stations (<K> by issuer), <M> nodes`.
GitHub and Codeberg get the same files.
All files come from the same harvest as the zip named in `wnm_latest.json`.
The git history of this folder is the history of the runs.

How each station gets its centre-id, and which rules are choices rather than
data: [`docs/wsi_node_allocation.md`](docs/wsi_node_allocation.md). In short,
as soon as one WSI of a station, primary or secondary, matches an issuer rule,
the station goes to the issuer's node, not to its territory's:

- in the Scripps list (OceanOPS API): `us-ucsd-scripps-ldl-wigos`
  ([rules](docs/wsi_node_allocation.md#scripps-and-oceanops-stations));
- other WSIs of issuers 22000 to 22009: `org-oceanops-wigos`;
- issuer 20008 or `0-<country code>-0-<3 letters>`, a **GAW station**:
  `int-wmo-gaw-wigos`
  ([definition](docs/wsi_node_allocation.md#definition-of-a-gaw-station)).

## Files

| File | What it is |
|---|---|
| **`reference/`** | maintained by people, read by every run |
| [`Countries_WIGOS_Nodes.csv`](#reference) | centre-id of each territory |
| [`Territory_Name_Mapping.csv`](#reference) | territory names that differ between sources |
| [`Issuer_Name_Mapping.csv`](#reference) | centre-id of each issuer (`scripps`, `oceanops`, `gaw`) |
| [`Scripps_WSIs.json`](#reference) | the Scripps stations: last good answer of the OceanOPS API |
| [`WSI_Node_Overrides.csv`](#reference) | manual allocations, win over everything |
| [`iso_codes.json`](#reference) | ISO 3166-1 codes |
| [`wigos_config.json`](#reference) | file names |
| **`results/`** | rewritten by every run |
| [`wnm_latest.json`](#wnm_latestjson) | where to download the newest zip |
| [`wsi_territory.csv`](#wsi_territorycsv-and-wsi_issuercsv) | stations attached to a territory, with their secondary WSIs |
| [`wsi_issuer.csv`](#wsi_territorycsv-and-wsi_issuercsv) | stations attached to an issuer (Scripps, OceanOPS, GAW), with their secondary WSIs |
| [`wigos_nodes_wsi.yml`](#wigos_nodes_wsiyml) | for each WIGOS node, the regexes of the WSIs it accepts and rejects |
| [`wsi_harvest_report.md`](#wsi_harvest_reportmd) | report of the latest run: sources, changes, data issues |
| [`runs.csv`](#runscsv) | one line per run, with the key counts |

`results/verify_results.csv` (one line per WSI checked, ~15 MB) is written in
`WSI_MAPPING_DIR` but not pushed.

## `reference/`

Edited by hand, in `WSI_MAPPING_DIR/reference/` (the run publishes the copies
it used). All are comma-separated, with lowercase headers; a field holding a
comma is in double quotes.

| File | Content |
|---|---|
| `Countries_WIGOS_Nodes.csv` | `territory,wis2_node_wigos,node_source,alternate`: the centre-id of each territory (empty: no node) and where it comes from |
| `Territory_Name_Mapping.csv` | `export_name,node_name`: territory names that differ between the sources. With ISO codes in `wsi_territory.csv`, only still needed for node names not found in `iso_codes.json` (`Curaçao and Sint Maarten`, `Naoero`, `Netherlands (Kingdom of the)`) |
| `Issuer_Name_Mapping.csv` | `issuer,wis2_node_wigos,node_source,alternate`: the centre-id of each issuer (`scripps,us-ucsd-scripps-ldl-wigos`, `oceanops,org-oceanops-wigos`, `gaw,int-wmo-gaw-wigos`). Which WSIs belong to an issuer is set in the code |
| `Scripps_WSIs.json` | not edited by hand: the answer of the OceanOPS API `https://www.ocean-ops.org/api/data/wigos/scripps/wigos-ids` (`centreId`, `updatedAt`, `count`, `wigosIds`), fetched at every run and saved when the list changes; used as it is when the API fails |
| `WSI_Node_Overrides.csv` | `wsi_pattern,wis2_node_wigos,reason,source,date`: forces a WSI or a pattern of WSIs to a centre-id; see [the rules](docs/wsi_node_allocation.md#overrides) |
| `iso_codes.json` | ISO 3166-1 list (numeric, alpha-2, alpha-3, names), made by `gen_iso_codes.js` |
| `wigos_config.json` | file names: `export`, `issuer_export`, `nodes`, `name_mapping`, `issuer_mapping`, `overrides`, `iso_codes`, `scripps_list`, `result`, `report`, `verify`. A key missing from an older file is added with its built-in value |

## `results/`

### `wnm_latest.json`

The WIS2 Notification Message of the newest zip, as published on MQTT. The zip
itself is not in the repository (it is ~225 MB); `links[0].href` points to it on
`BASE_URL`:

| Field | Meaning |
|---|---|
| `links[0].href` | download URL of the zip |
| `links[0].length` | size in bytes |
| `properties.integrity` | SHA-512 of the zip (base64) |
| `properties.datetime` | harvest start (UTC) |
| `properties.pubtime` | when the WNM was made |
| `properties.data_id` | `<CENTRE_ID>/metadata/<zip name>` |

Download the newest zip:

```sh
url=$(curl -s https://raw.githubusercontent.com/<owner>/<repository>/main/wsi_mapping/results/wnm_latest.json | jq -r '.links[0].href')
# on Codeberg: https://codeberg.org/<owner>/<repository>/raw/branch/main/wsi_mapping/results/wnm_latest.json
curl -O "$url"
```

Only the last `KEEP_FILES` zips (7 days) stay on the server: older versions of
this file in the git history point to zips that are gone.

### `wsi_territory.csv` and `wsi_issuer.csv`

```
wigos_id_tx,territory,secondary_1,secondary_2,…
0-20000-0-40904,AFG,,
```

```
wigos_id_tx,issuer,secondary_1,secondary_2
0-604-1-16483404,gaw,0-20008-0-MPO,0-604-1-84618
```

- One line per station: its primary WSI, its territory (3-letter ISO 3166
  code) or its issuer, then its secondary WSIs, as many columns as the station
  with the most secondary WSIs needs. Sorted by territory or issuer, then WSI.
- Each station is in exactly one of the two files: in `wsi_issuer.csv` when its
  primary WSI or one of its secondary WSIs matches an issuer rule (in the
  Scripps list; issuer 22000 to 22009; issuer 20008, or
  `0-<country code>-0-<3 letters>`), otherwise in `wsi_territory.csv`. See
  [the rules](docs/wsi_node_allocation.md).
- The territory is the station's current `wmdr:territoryName` in OSCAR (the
  one with no end date, else the one that started last).
- Every live (not deleted) station is kept, except:
  - primary WSIs not starting with `0-`
  - in `wsi_territory.csv`: stations with no territory, or territory
    `inapplicable`

### `wigos_nodes_wsi.yml`

For each WIGOS node, the regexes of the WSIs it accepts:

```yaml
pe-senamhi-wigos:
  territory: 'per'
  wsi-patterns:
    accept:
      - '^0-604-1-.*$'
    reject:
      - '^0-604-1-(?:16483404|84618)$'
int-wmo-gaw-wigos:
  territory: null
  wsi-patterns:
    accept:
      - '^0-20008-0-.*$'
      - '^0-604-1-(?:16483404|84618)$'
```

- **A node accepts a WSI when one of its `accept` patterns matches it and none
  of its `reject` patterns does.** Every WSI is accepted by one node only.
- Key: the node's centre-id (from `Countries_WIGOS_Nodes.csv` or
  `Issuer_Name_Mapping.csv`).
- `territory`: ISO 3166 alpha-3 code, lower case; a node for several
  territories lists them all (`'cuw / sxm'`); `null` for an issuer node.
- `accept`, for a territory node:
  - `^0-<ISO numeric code>-<issue>-.*$`: catch-all for the territory's own
    country code, one per issue number (combined regexes above 20 issue
    numbers). A territory with no station under its own code still gets
    `^0-<code>-.*$`, so future stations match. So does a node whose
    territory has no station left (all of them attached to an issuer).
  - When another territory also uses that country code, the catch-all is
    narrowed to the WMO blocks (first 2 characters of the local id) that only
    this territory uses.
  - Every other WSI of the territory (`0-20000-0-…`, `0-20001-…`, another
    country's code…) is listed exactly, in compact regexes, one per issuer (cut at 256 characters).
- `accept`, for an issuer node: a catch-all for the issuer's own prefix
  (`^0-20008-0-.*$`), and the other WSIs of its stations (primary and
  secondary) listed exactly. `us-ucsd-scripps-ldl-wigos` has no catch-all: exactly
  the WSIs of the Scripps list. `org-oceanops-wigos`: `^0-2200[0-9]-.*$`.
- `accept` also holds the lines of `WSI_Node_Overrides.csv` for that node.
- `reject`, only when needed: WSIs that the node's `accept` patterns match but
  that belong to another node (issuer or override), in one regex per prefix
  (`^0-840-0-(?:ACG|AFO|…)$`); `org-oceanops-wigos` rejects the Scripps list.
- No regex is longer than 256 characters: a longer list (WSIs, or issue
  numbers of a combined catch-all) is cut into consecutive runs, one regex per
  run. Override lines are used as they are.
- Checked at every run: each WSI is accepted by its own node and no other.
- Territories with no node centre-id in `Countries_WIGOS_Nodes.csv` are not in
  the YAML; their stations match no node. They are listed in section 3 of
  `wsi_harvest_report.md`.

### `wsi_harvest_report.md`

The report of the **latest run only** (about 50 KB). Earlier reports are in the
git history of the file: the "History" button on GitHub or Codeberg shows any day's report, and
a comparison shows what changed between two days.

| Section | Content |
|---|---|
| Sources | each harvested source: name and id, protocol, endpoint, format, harvest start and end (UTC), records, deleted records, complete or not, file written |
| Changes since the previous run | key counts before / after, then WSIs added, WSIs removed, WSIs whose territory or issuer changed, nodes added or removed, nodes whose patterns changed (up to 50 listed per type) |
| Summary | counts: WSIs, territories, nodes, issuer stations, overrides, rejects, checks |
| 1 | country codes used by more than one territory; same local ID under different issuers |
| 2 | invalid WSIs (skipped) |
| 3 | territories without node centre-id (not in the YAML), nodes without station, centre-id sources and proposals |
| 4 | territories using several issue numbers |
| 5 | unusual WSI structures (e.g. `0-NNN-20000-…`, leading zeros, rare issuers) |
| 6 | territories with no station under their own country code |
| 7 | input file format |
| 8 | territory names that differ between the input files |
| 9 | checks (WSI matched by the wrong node, etc.) |
| 10 | issuer nodes: stations, patterns, the Scripps list (where it was taken from, its size, the API's centre-id), station count per rule, and every station not attached by the first rule of its issuer on its primary WSI, with its rule |
| 11 | overrides: each line, the WSIs it matches and those it moved |
| 12 | rejects: each rejected pattern and the node it belongs to |

Today there is one source, `oscar-surface`: OSCAR/Surface (WMO), through its
OAI-PMH 2.0 endpoint (`https://oscar.wmo.int/oai/provider`, or
`oscardepl.wmo.int` with `OSCAR_ENV=depl`), records in WMDR 2017 format. A
future source adds a row to the Sources table.

### `runs.csv`

One line per run, oldest first (comma-separated, so GitHub and Codeberg show
it as a table):

| Column | Meaning |
|---|---|
| `run_utc` | when the WIGOS files were made |
| `sources` | source ids, joined with `+` |
| `outputs` | files written from the sources (the zip) |
| `records` / `deleted` | records received / deleted records skipped |
| `complete` | `yes` if every source was harvested completely |
| `wsis_kept` / `wsis_left_out` | stations in `wsi_territory.csv` and `wsi_issuer.csv` / stations left out |
| `territories` / `nodes` | territories in `wsi_territory.csv` / nodes in the YAML |
| `territories_without_node` | territories with no node centre-id |
| `invalid_wsis` | WSIs with an invalid format |
| `wsis_not_matched_own_node` / `wsis_matched_other_node` | YAML checks (both should be 0) |
| `verification` | `passed` / `failed` (`verify_wigos_yml.js`) |
