"""WSI -> territory list and WIGOS node YAML, made from the harvest.

During the harvest, each record's WSI and territory code are collected
(``territory_code``). After a complete harvest, ``build_wigos`` writes, in one
work folder:

  wsi_territory.csv     WIGOS_ID_TX;TERRITORY (3-letter ISO code), kept rows only
  wigos_nodes_wsi.yml   made by gen_wigos_yml.js
  WIGOS_data_issues.md  made by gen_wigos_yml.js (run history, newest first)
  verify_results.csv    made by verify_wigos_yml.js
  wnm_latest.json       the WNM of the zip from the same harvest

The reference files (node list, name mapping, ISO codes) are copied from
oscar_export/wigos/ into the work folder on every run, so the folder holds
every input and output of the last run.

A WSI is left out of the CSV when it does not start with "0-", when its issuer
is 2200x (0-2200x-...), or when the station has no territory or the territory
"inapplicable".
"""

from dataclasses import dataclass
import json
import logging
import os
from pathlib import Path
import re
import shutil
import subprocess

from lxml import etree

LOGGER = logging.getLogger(__name__)

SCRIPTS_DIR = Path(__file__).parent / 'wigos'
REFERENCE_FILES = ('Countries_WIGOS_Nodes.csv', 'Territory_Name_Mapping.csv',
                   'iso_codes.json')
CSV_NAME = 'wsi_territory.csv'
WNM_NAME = 'wnm_latest.json'
CONFIG = {
    'folder': '.',
    'export_file': CSV_NAME,
    'nodes_file': 'Countries_WIGOS_Nodes.csv',
    'name_mapping_file': 'Territory_Name_Mapping.csv',
    'iso_codes_file': 'iso_codes.json',
    'yaml_output_file': 'wigos_nodes_wsi.yml',
    'report_file': 'WIGOS_data_issues.md',
    'verify_output_file': 'verify_results.csv',
}

_NS = {'wmdr': 'http://def.wmo.int/wmdr/2017',
       'gml': 'http://www.opengis.net/gml/3.2'}
_HREF = '{http://www.w3.org/1999/xlink}href'
_EXCLUDED_ISSUER = re.compile(r'^0-2200\d-')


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


def keep(wsi: str, code: str | None) -> bool:
    return (wsi.startswith('0-') and not _EXCLUDED_ISSUER.match(wsi)
            and code is not None and code != 'inapplicable')


@dataclass
class WigosResult:
    folder: Path
    rows: int
    skipped: int
    nodes: int
    verified: bool


def _atomic_write(path: Path, text: str) -> None:
    part = path.with_name(path.name + '.part')
    part.write_text(text, encoding='utf-8')
    os.replace(part, path)


def _node(script: str, folder: Path) -> None:
    proc = subprocess.run(['node', str(SCRIPTS_DIR / script),
                           str(folder / 'wigos_config.json')],
                          capture_output=True, text=True, timeout=1800)
    for line in (proc.stdout + proc.stderr).splitlines():
        LOGGER.info(f'{script}: {line}')
    if proc.returncode:
        raise RuntimeError(f'{script} failed (exit {proc.returncode})')


def build_wigos(territories: dict[str, str | None], folder: Path,
                wnm: dict | None = None) -> WigosResult:
    """Write the CSV (and the WNM, if given), then run gen_wigos_yml.js and
    verify_wigos_yml.js."""

    folder.mkdir(parents=True, exist_ok=True)
    if wnm is not None:
        _atomic_write(folder / WNM_NAME, json.dumps(wnm, indent=2) + '\n')
    rows = sorted(((w, c) for w, c in territories.items() if keep(w, c)),
                  key=lambda r: (r[1], r[0]))
    _atomic_write(folder / CSV_NAME, 'WIGOS_ID_TX;TERRITORY\n'
                  + ''.join(f'{w};{c}\n' for w, c in rows))
    skipped = len(territories) - len(rows)
    LOGGER.info(f'Wrote {folder / CSV_NAME}: {len(rows)} WSIs '
                f'({skipped} left out: not 0-, issuer 2200x or no territory)')

    for name in REFERENCE_FILES:
        shutil.copyfile(SCRIPTS_DIR / name, folder / name)
    _atomic_write(folder / 'wigos_config.json', json.dumps(CONFIG, indent=1) + '\n')

    _node('gen_wigos_yml.js', folder)
    try:
        _node('verify_wigos_yml.js', folder)
        verified = True
    except RuntimeError as exc:
        LOGGER.error(f'YAML verification: {exc}')
        verified = False
    yml = (folder / CONFIG['yaml_output_file']).read_text(encoding='utf-8')
    nodes = sum(1 for line in yml.splitlines() if line and line[0] not in ' #')
    return WigosResult(folder, len(rows), skipped, nodes, verified)


def push_wigos(result: WigosResult, cfg, harvest: str) -> str | None:
    """Commit the WIGOS files to cfg.github_repo (see github.py)."""
    from oscar_export.github import FILES, GitHub

    if not cfg.github_token:
        raise RuntimeError('GITHUB_REPO is set but GITHUB_TOKEN is not')
    if not result.verified:
        raise RuntimeError('YAML verification failed: not pushed to GitHub')
    message = (f'WIGOS nodes from OSCAR harvest {harvest}: '
               f'{result.rows} WSIs, {result.nodes} nodes')
    return GitHub(cfg.github_repo, cfg.github_token).push(
        result.folder, FILES, cfg.github_branch, cfg.github_path, message)
