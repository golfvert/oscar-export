"""WSI -> territory and issuer lists, and WIGOS node YAML, made from the harvest.

During the harvest, each record's WSI, territory code and secondary WSIs are
collected (``territory_code``, ``secondary_wsis``). After a complete harvest,
``build_wigos`` works in the mapping folder:

  reference/            maintained by people, read by every run; a missing
                        file is copied from oscar_export/wigos/
    wigos_config.json   file names
    Countries_WIGOS_Nodes.csv, Territory_Name_Mapping.csv, iso_codes.json
    Issuer_Name_Mapping.csv   issuer -> centre-id
    WSI_Node_Overrides.csv    manual allocations, win over everything
    Scripps_WSIs.json   the Scripps stations: the last good answer of the
                        OceanOPS API (SCRIPPS_API), fetched at every run
  results/              rewritten by every run
    wsi_territory.csv   wigos_id_tx,territory,secondary_1,... (stations of a territory)
    wsi_issuer.csv      wigos_id_tx,issuer,secondary_1,...    (stations of an issuer)
    wigos_nodes_wsi.yml made by gen_wigos_yml.js
    wsi_harvest_report.md  gen_wigos_yml.js, plus Sources and Changes
                        (report.py); latest run only
    runs.csv            one line per run (report.py)
    verify_results.csv  made by verify_wigos_yml.js (not published)
    wnm_latest.json     the WNM of the zip from the same harvest

A station goes to the issuer file when its primary WSI or one of its secondary
WSIs matches a rule of ISSUER_RULES (in the Scripps list: scripps; issuer 22000
to 22009: oceanops; issuer 20008, or 0-<country code>-0-<3 letters>: gaw);
otherwise to the territory file. These are choices, documented in
docs/wsi_node_allocation.md.

A station is left out when its primary WSI does not start with "0-", and, in
the territory file only, when it has no territory or the territory
"inapplicable".
"""

import csv
from dataclasses import dataclass
import io
import json
import logging
import os
from pathlib import Path
import re
import shutil
import subprocess

from lxml import etree
import requests

from oscar_export import report

LOGGER = logging.getLogger(__name__)

SCRIPTS_DIR = Path(__file__).parent / 'wigos'
REFERENCE_DIR = 'reference'
RESULTS_DIR = 'results'
CONFIG_NAME = 'wigos_config.json'
WNM_NAME = 'wnm_latest.json'
# Reference files: config key -> built-in default in oscar_export/wigos/
REFERENCE_KEYS = ('nodes', 'name_mapping', 'issuer_mapping', 'overrides', 'iso_codes',
                  'scripps_list')
# A station whose primary or secondary WSI matches one of these rules belongs
# to the issuer (name in Issuer_Name_Mapping.csv), not to its territory. The
# first rule matched wins. Choices, not derived from the data: see
# docs/wsi_node_allocation.md.
# (issuer, description, regex); the description is shown in the report.
# LIST: the WSI is in the issuer's list (ISSUER_LISTS), not a regex.
LIST = None
ISSUER_RULES = (
    ('scripps', 'in the OceanOPS list of Scripps stations', LIST),
    ('oceanops', 'issuer 22000 to 22009', r'^0-2200\d-'),
    ('gaw', 'issuer 20008', r'^0-20008-'),
    ('gaw', '0-<country code>-0-<3 letters>', r'^0-\d{1,3}-0-[A-Za-z]{3}$'),
)
# Issuer -> config key of its list in reference/. The issuer's node accepts
# exactly the WSIs of its list (and the WSIs of its stations), nothing else.
ISSUER_LISTS = {'scripps': 'scripps_list'}
# Issuer -> extra accept pattern of its node, so that its future stations match.
ISSUER_ACCEPT = {'oceanops': '^0-2200[0-9]-.*$'}
# The Scripps list comes from this OceanOPS API: JSON
# {"centreId": ..., "updatedAt": ..., "count": n, "wigosIds": [...]}.
SCRIPPS_API = 'https://www.ocean-ops.org/api/data/wigos/scripps/wigos-ids'
_SCRIPPS_WSI = re.compile(r'^0-2200\d-\d+-[^\s,;]+$')
_RULES = tuple((i, re.compile(rx) if rx else LIST) for i, _, rx in ISSUER_RULES)
# Files written in the mapping folder root by versions before reference/ and
# results/: results are moved to results/, copies of reference files removed.
_OLD_RESULTS = ('wsi_territory.csv', 'wigos_nodes_wsi.yml', 'wsi_harvest_report.md',
                'runs.csv', 'verify_results.csv', 'wnm_latest.json')
_OLD_COPIES = ('Countries_WIGOS_Nodes.csv', 'Territory_Name_Mapping.csv',
               'iso_codes.json', 'wigos_config.json', 'WIGOS_data_issues.md')

_NS = {'wmdr': 'http://def.wmo.int/wmdr/2017',
       'gml': 'http://www.opengis.net/gml/3.2'}
_HREF = '{http://www.w3.org/1999/xlink}href'


def territory_code(wmdr: etree._Element) -> str | None:
    """The station's current territory code (e.g. 'DZA'), or None.

    With several territories, the current one (no endPosition) wins, then the
    one with the latest beginPosition.
    """
    best = None  # (is_current, begin, code)
    for t in wmdr.iterfind('.//wmdr:Territory', _NS):
        name = t.find('wmdr:territoryName', _NS)
        href = name.get(_HREF) if name is not None else None
        if not href:
            continue
        code = href.rstrip('/').rsplit('/', 1)[-1]
        begin = (t.findtext('.//gml:beginPosition', '', _NS) or '').strip()
        end = t.find('.//gml:endPosition', _NS)
        current = end is None or not (end.text or '').strip()
        key = (current, begin, code)
        if best is None or key > best:
            best = key
    return best[2] if best else None


def secondary_wsis(wmdr: etree._Element) -> list[str]:
    """The station's secondary WSIs: the comma-separated list in the
    gml:identifier of its wmdr:ObservingFacility, without the first one
    (the primary WSI)."""
    ident = wmdr.find('.//wmdr:ObservingFacility/gml:identifier', _NS)
    if ident is None or not ident.text:
        return []
    ids = [i.strip() for i in ident.text.split(',') if i.strip()]
    return list(dict.fromkeys(i for i in ids[1:] if i != ids[0]))


def issuer_of(wsi: str, secondaries: list[str],
              lists: dict[str, set[str]] | None = None) -> str | None:
    """The issuer (e.g. 'gaw') the station belongs to, or None: the first
    rule of ISSUER_RULES matched by its WSIs, primary then secondary ones.
    lists: issuer -> its WSIs, for the LIST rules (none given: never match)."""
    lists = lists or {}
    for w in [wsi, *secondaries]:
        for issuer, rx in _RULES:
            if w in lists.get(issuer, ()) if rx is LIST else rx.match(w):
                return issuer
    return None


def valid_primary(wsi: str) -> bool:
    return wsi.startswith('0-')


def keep(wsi: str, code: str | None) -> bool:
    """A station of the territory file."""
    return valid_primary(wsi) and code is not None and code != 'inapplicable'


@dataclass
class WigosResult:
    folder: Path
    rows: int            # stations in the territory and issuer files
    skipped: int
    nodes: int
    verified: bool
    files: tuple[str, ...] = ()   # paths relative to folder, to publish
    issuer_rows: int = 0


def _atomic_write(path: Path, text: str) -> None:
    part = path.with_name(path.name + '.part')
    part.write_text(text, encoding='utf-8')
    os.replace(part, path)


def check_scripps(data) -> str | None:
    """What is wrong with an answer of the Scripps API, or None."""
    if not isinstance(data, dict) or not isinstance(data.get('wigosIds'), list):
        return 'no list "wigosIds"'
    ids = data['wigosIds']
    if not ids:
        return 'empty list'
    if data.get('count') != len(ids):
        return f'count is {data.get("count")} but the list has {len(ids)} WSIs'
    bad = [w for w in ids if not isinstance(w, str) or not _SCRIPPS_WSI.match(w)]
    if bad:
        return f'{len(bad)} WSIs are not of issuer 22000 to 22009, e.g. {bad[0]!r}'
    if not isinstance(data.get('centreId'), str) or not data['centreId']:
        return 'no "centreId"'
    return None


def fetch_scripps(url: str = SCRIPPS_API) -> dict:
    """The answer of the Scripps API, checked."""
    resp = requests.get(url, timeout=120, headers={'Accept': 'application/json'})
    resp.raise_for_status()
    data = resp.json()
    error = check_scripps(data)
    if error:
        raise ValueError(f'{url}: {error}')
    return data


@dataclass
class IssuerList:
    issuer: str
    file: str           # name in reference/
    wsis: set[str]
    centre_id: str      # as given by the API
    updated: str        # the API's updatedAt
    source: str         # where this run took it from, for the report


def scripps_list(path: Path, fetch=None) -> IssuerList:
    """Fetch the Scripps list; save a good answer to path. If the API fails,
    use the copy already in path (the last good answer)."""
    try:
        data = (fetch or fetch_scripps)()
        try:
            old = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            old = {}
        # updatedAt is the time of the request: rewrite only when the list changes
        if (sorted(old.get('wigosIds') or []) != sorted(data['wigosIds'])
                or old.get('centreId') != data['centreId']):
            _atomic_write(path, json.dumps(data, indent=1) + '\n')
            LOGGER.info(f'Scripps list changed: saved to {path}')
        source = f'OceanOPS API {SCRIPPS_API}'
        LOGGER.info(f'Scripps list: {len(data["wigosIds"])} WSIs from {SCRIPPS_API}')
    except Exception as exc:
        data = json.loads(path.read_text(encoding='utf-8'))
        error = check_scripps(data)
        if error:
            raise RuntimeError(f'Scripps list: API failed ({exc}) and {path}: {error}')
        source = f'saved copy {path.name}: the API failed ({exc})'
        LOGGER.warning(f'Scripps list: API failed ({exc}); using {path} '
                       f'({len(data["wigosIds"])} WSIs, updated {data.get("updatedAt")})')
    return IssuerList('scripps', path.name, set(data['wigosIds']), data['centreId'],
                      str(data.get('updatedAt', '')), source)


def _node(script: str, config: Path, results: Path,
          lists: dict[str, IssuerList] | None = None) -> None:
    lists = lists or {}
    rules = json.dumps([
        {'issuer': i, 'rule': d, 'regex': rx}
        | ({'list': lists[i].file, 'list_source': lists[i].source,
            'list_updated': lists[i].updated, 'list_centre_id': lists[i].centre_id}
           if rx is LIST and i in lists else {})
        | ({'accept': ISSUER_ACCEPT[i]} if i in ISSUER_ACCEPT else {})
        for i, d, rx in ISSUER_RULES])
    proc = subprocess.run(['node', str(SCRIPTS_DIR / script), str(config),
                           str(results), rules],
                          capture_output=True, text=True, timeout=1800)
    for line in (proc.stdout + proc.stderr).splitlines():
        LOGGER.info(f'{script}: {line}')
    if proc.returncode:
        raise RuntimeError(f'{script} failed (exit {proc.returncode})')


def station_csv(head: str, rows: list[tuple[str, str, list[str]]]) -> str:
    """wigos_id_tx,<head>,secondary_1,...: as many secondary columns as the
    station with the most secondary WSIs needs."""
    width = max((len(r[2]) for r in rows), default=0)
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\n')
    w.writerow(['wigos_id_tx', head] + [f'secondary_{i}' for i in range(1, width + 1)])
    for wsi, value, sec in rows:
        w.writerow([wsi, value, *sec, *[''] * (width - len(sec))])
    return out.getvalue()


def prepare(folder: Path) -> tuple[Path, Path, dict]:
    """Create reference/ and results/, move the files of earlier versions,
    copy missing reference files from the built-in defaults. Returns the
    reference folder, the results folder and the config."""
    old = folder.parent / 'wigos'  # folder name of earlier versions
    if not folder.exists() and old.is_dir() and folder.name == 'wsi_mapping':
        old.rename(folder)
        LOGGER.info(f'Renamed {old} to {folder}')
    ref, res = folder / REFERENCE_DIR, folder / RESULTS_DIR
    ref.mkdir(parents=True, exist_ok=True)
    res.mkdir(parents=True, exist_ok=True)
    for name in _OLD_RESULTS:
        if (folder / name).exists() and not (res / name).exists():
            os.replace(folder / name, res / name)
            LOGGER.info(f'Moved {name} to {res}')
    for name in _OLD_COPIES:  # were copies of the built-in files
        (folder / name).unlink(missing_ok=True)
    if not (ref / CONFIG_NAME).exists():
        shutil.copyfile(SCRIPTS_DIR / CONFIG_NAME, ref / CONFIG_NAME)
    config = json.loads((ref / CONFIG_NAME).read_text(encoding='utf-8'))
    defaults = json.loads((SCRIPTS_DIR / CONFIG_NAME).read_text(encoding='utf-8'))
    missing = [k for k in defaults if k not in config]
    if missing:  # keys added by a newer version: take the built-in names
        config |= {k: defaults[k] for k in missing}
        _atomic_write(ref / CONFIG_NAME, json.dumps(config, indent=1) + '\n')
        LOGGER.info(f'Added {", ".join(missing)} to {ref / CONFIG_NAME}')
    for key in REFERENCE_KEYS:
        if not (ref / config[key]).exists():
            shutil.copyfile(SCRIPTS_DIR / defaults[key], ref / config[key])
            LOGGER.info(f'Copied the built-in {config[key]} to {ref}')
    return ref, res, config


def build_wigos(territories: dict[str, str | None], folder: Path,
                wnm: dict | None = None,
                sources: list[report.Source] | None = None,
                secondaries: dict[str, list[str]] | None = None,
                fetch=None) -> WigosResult:
    """Fetch the Scripps list, write the station files (and the WNM, if
    given), run gen_wigos_yml.js and verify_wigos_yml.js, then finish the
    report and runs.csv."""
    secondaries = secondaries or {}
    ref, res, config = prepare(folder)
    scripps = scripps_list(ref / config['scripps_list'], fetch)
    lists = {'scripps': scripps}
    sets = {k: v.wsis for k, v in lists.items()}
    previous = report.read_previous(res, (config['export'], config['issuer_export']),
                                    config['result'])
    if wnm is not None:
        _atomic_write(res / WNM_NAME, json.dumps(wnm, indent=2) + '\n')

    by_issuer, by_territory = [], []
    for wsi, code in territories.items():
        sec = secondaries.get(wsi, [])
        issuer = issuer_of(wsi, sec, sets)
        if issuer and valid_primary(wsi):
            by_issuer.append((wsi, issuer, sec))
        elif not issuer and keep(wsi, code):
            by_territory.append((wsi, code, sec))
    by_territory.sort(key=lambda r: (r[1], r[0]))
    by_issuer.sort(key=lambda r: (r[1], r[0]))
    _atomic_write(res / config['export'], station_csv('territory', by_territory))
    _atomic_write(res / config['issuer_export'], station_csv('issuer', by_issuer))
    kept = len(by_territory) + len(by_issuer)
    skipped = len(territories) - kept
    LOGGER.info(f'Wrote {config["export"]} ({len(by_territory)} stations) and '
                f'{config["issuer_export"]} ({len(by_issuer)} stations); '
                f'{skipped} left out: not 0- or no territory')

    _node('gen_wigos_yml.js', ref / CONFIG_NAME, res, lists)
    try:
        _node('verify_wigos_yml.js', ref / CONFIG_NAME, res)
        verified = True
    except RuntimeError as exc:
        LOGGER.error(f'YAML verification: {exc}')
        verified = False
    wsis = {w: c for w, c, _ in by_territory} | {w: i for w, i, _ in by_issuer}
    report.finish_report(res, previous, sources or [], wsis, skipped, verified,
                         yaml_name=config['result'])
    nodes = len(report.read_yaml_nodes(res / config['result']))
    files = tuple(f'{REFERENCE_DIR}/{n}' for n in
                  [CONFIG_NAME, *(config[k] for k in REFERENCE_KEYS)]) + tuple(
        f'{RESULTS_DIR}/{n}' for n in
        [config['export'], config['issuer_export'], config['result'],
         config['report'], report.RUNS_NAME, WNM_NAME])
    return WigosResult(folder, kept, skipped, nodes, verified, files, len(by_issuer))


@dataclass
class Target:
    """A repository the WSI mapping files are committed to."""
    label: str      # GitHub, Codeberg
    repo: str
    token: str | None
    branch: str
    path: str
    url: str = ''   # Forgejo server (Codeberg only)


def targets(cfg) -> list[Target]:
    """The repositories set in the configuration."""
    out = []
    if cfg.github_repo:
        out.append(Target('GitHub', cfg.github_repo, cfg.github_token,
                          cfg.github_branch, cfg.github_path))
    if cfg.codeberg_repo:
        out.append(Target('Codeberg', cfg.codeberg_repo, cfg.codeberg_token,
                          cfg.codeberg_branch, cfg.codeberg_path, cfg.codeberg_url))
    return out


def push_mapping(result: WigosResult, target: Target, harvest: str) -> str | None:
    """Commit the WSI mapping files to one repository."""
    from oscar_export.forgejo import Forgejo
    from oscar_export.github import GitHub, obsolete_paths

    name = target.label.upper()
    if not target.token:
        raise RuntimeError(f'{name}_REPO is set but {name}_TOKEN is not')
    if not result.verified:
        raise RuntimeError(f'YAML verification failed: not pushed to {target.label}')
    message = (f'WSI mapping from OSCAR harvest {harvest}: '
               f'{result.rows} stations ({result.issuer_rows} by issuer), '
               f'{result.nodes} nodes')
    client = (Forgejo(target.repo, target.token, target.url) if target.url
              else GitHub(target.repo, target.token))
    return client.push(result.folder, result.files, target.branch, target.path,
                       message, remove=obsolete_paths(target.path, result.files))
