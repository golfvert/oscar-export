"""Stream harvested records into a zip file, written atomically."""

import base64
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import zipfile

from lxml import etree

from oscar_export.harvest import HarvestClient, HarvestStats
from oscar_export.wigos import secondary_wsis, territory_code

LOGGER = logging.getLogger(__name__)

_SAFE = re.compile(r'[^A-Za-z0-9._-]')


@dataclass
class ArchiveResult:
    path: Path
    size: int
    sha512_b64: str
    created: datetime
    stats: HarvestStats
    territories: dict[str, str | None] = field(default_factory=dict)  # WSI -> code
    finished: datetime | None = None
    endpoint: str = ''
    env: str = ''
    secondaries: dict[str, list[str]] = field(default_factory=dict)  # WSI -> others


def safe_name(identifier: str) -> str:
    return _SAFE.sub('_', identifier)


def file_sha512_b64(path: Path) -> str:
    h = hashlib.sha512()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return base64.b64encode(h.digest()).decode('ascii')


def build_archive(client: HarvestClient, output_dir: Path,
                  max_pages: int | None = None) -> ArchiveResult:
    """Harvest everything into ``output_dir/oscar-surface-wmdr-<ts>.zip``.

    The zip is written as ``<name>.zip.part`` and only renamed on success, so
    a failed run never leaves a file that looks complete.
    """

    created = datetime.now(timezone.utc).replace(microsecond=0)
    stamp = created.strftime('%Y%m%dT%H%M%SZ')
    output_dir.mkdir(parents=True, exist_ok=True)
    final = output_dir / f'oscar-surface-wmdr-{stamp}.zip'
    part = output_dir / f'{final.name}.part'

    stats = HarvestStats()
    index: dict[str, str] = {}  # identifier -> datestamp
    territories: dict[str, str | None] = {}
    secondaries: dict[str, list[str]] = {}

    try:
        with zipfile.ZipFile(part, 'w', compression=zipfile.ZIP_DEFLATED,
                             compresslevel=6, allowZip64=True) as zf:
            for rec in client.harvest_records(max_pages=max_pages, stats=stats):
                if rec.identifier in index:
                    # list can shift while a multi-hour harvest runs
                    stats.duplicates += 1
                    LOGGER.warning(f'Duplicate {rec.identifier}; keeping first')
                    continue
                index[rec.identifier] = rec.datestamp
                territories[rec.identifier] = territory_code(rec.element)
                if sec := secondary_wsis(rec.element):
                    secondaries[rec.identifier] = sec
                zf.writestr(f'{safe_name(rec.identifier)}.xml',
                            etree.tostring(rec.element, xml_declaration=True,
                                           encoding='UTF-8'))
                stats.records += 1

            manifest = {
                'source': client.harvest_url,
                'env': client.env,
                'created': created.isoformat().replace('+00:00', 'Z'),
                'complete': stats.complete and max_pages is None,
                'complete_list_size': stats.complete_list_size,
                'headers_seen': stats.headers_seen,
                'records': stats.records,
                'deleted': stats.deleted,
                'duplicates_skipped': stats.duplicates,
                'pages': stats.pages,
                'files': {f'{safe_name(k)}.xml': {'identifier': k, 'datestamp': v}
                          for k, v in index.items()},
            }
            zf.writestr('manifest.json', json.dumps(manifest, indent=2))
        os.replace(part, final)
    except BaseException:
        part.unlink(missing_ok=True)
        raise

    size = final.stat().st_size
    LOGGER.info(f'Wrote {final} ({size:,} bytes, {stats.records} records)')
    finished = datetime.now(timezone.utc).replace(microsecond=0)
    return ArchiveResult(final, size, file_sha512_b64(final), created, stats,
                         territories, finished, client.harvest_url, client.env,
                         secondaries)
