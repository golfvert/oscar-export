"""WIS2 Notification Message (WNM) for a published zip."""

from datetime import datetime, timezone
import uuid

from oscar_export.archive import ArchiveResult
from oscar_export.config import Settings


def _z(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0) \
             .isoformat().replace('+00:00', 'Z')


def build_wnm(result: ArchiveResult, cfg: Settings) -> dict:
    filename = result.path.name
    return {
        'id': str(uuid.uuid4()),
        'conformsTo': ['http://wis.wmo.int/spec/wnm/1/conf/core'],
        'type': 'Feature',
        'geometry': None,
        'properties': {
            'data_id': f'{cfg.data_id_prefix}/{filename}',
            'metadata_id': cfg.metadata_id,
            'pubtime': _z(datetime.now(timezone.utc)),
            'datetime': _z(result.created),
            'integrity': {'method': 'sha512', 'value': result.sha512_b64},
            # WNM 1.3.0, permission /per/core/cache: Global Caches do not
            # cache the file and republish the WNM with the canonical link
            # unchanged.
            'cache': False,
        },
        'links': [{
            'href': f'{cfg.base_url}/{filename}',
            'rel': 'canonical',
            'type': 'application/zip',
            'length': result.size,
        }],
    }
