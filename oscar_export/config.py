"""All runtime settings, read from environment variables."""

from dataclasses import dataclass
import os
from pathlib import Path


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, '') else default


class ConfigError(ValueError):
    pass


def _required(name: str) -> str:
    value = _env(name)
    if value is None:
        raise ConfigError(f'{name} is required (see README.md)')
    return value


def _bool(name: str, default: bool) -> bool:
    return (_env(name, str(default)) or '').lower() in ('1', 'true', 'yes', 'on')


@dataclass
class Settings:
    centre_id: str
    base_url: str               # public URL of DATA_DIR; WNM link = BASE_URL/<file>
    topic: str                  # origin/a/wis2/<centre_id>/metadata
    metadata_id: str
    data_id_prefix: str
    mqtt_publish: bool          # publish the WNM (needs mqtt_broker)
    mqtt_broker: str | None     # e.g. ws://mosquitto:8080, mqtts://host:8883
    mqtt_username: str | None
    mqtt_password: str | None
    oscar_env: str
    data_dir: Path
    mapping_dir: Path | None    # WSI mapping files (CSV, YAML, report); None = off
    github_repo: str | None     # owner/name; None = no push
    github_token: str | None
    github_branch: str
    github_path: str            # subfolder in the repository
    codeberg_repo: str | None   # owner/name; None = no push
    codeberg_token: str | None
    codeberg_branch: str
    codeberg_path: str
    codeberg_url: str           # Codeberg or any Forgejo / Gitea server
    harvest_time: str           # HH:MM, local time (TZ)
    run_on_start: bool
    keep_files: int
    http_timeout: int
    http_retries: int
    max_pages: int | None       # testing only
    log_level: str

    @classmethod
    def from_env(cls) -> 'Settings':
        centre_id = _required('CENTRE_ID')
        # WIS2 metadata topic: fixed by design, from the centre id only
        topic = f'origin/a/wis2/{centre_id}/metadata'
        # data_id = topic without the "origin/a/wis2/" prefix, + filename
        default_prefix = f'{centre_id}/metadata'
        max_pages = _env('MAX_PAGES')
        data_dir = Path(_env('DATA_DIR', '/log'))
        mapping_dir = _env('WSI_MAPPING_DIR', str(data_dir / 'wsi_mapping'))
        return cls(
            centre_id=centre_id,
            base_url=_required('BASE_URL').rstrip('/'),
            topic=topic,
            metadata_id=_env('METADATA_ID', f'urn:wmo:md:{centre_id}:oscar-surface-wmdr'),
            data_id_prefix=_env('DATA_ID_PREFIX', default_prefix).rstrip('/'),
            mqtt_publish=_bool('MQTT_PUBLISH', True),
            mqtt_broker=_env('MQTT_PUB_BROKER'),
            mqtt_username=_env('MQTT_PUB_USERNAME'),
            mqtt_password=_env('MQTT_PUB_PASSWORD'),
            oscar_env=_env('OSCAR_ENV', 'prod'),
            data_dir=data_dir,
            mapping_dir=None if mapping_dir.lower() in ('off', 'none', 'false')
            else Path(mapping_dir),
            github_repo=_env('GITHUB_REPO'),
            github_token=_env('GITHUB_TOKEN'),
            github_branch=_env('GITHUB_BRANCH', 'main'),
            github_path=_env('GITHUB_PATH', 'wsi_mapping'),
            codeberg_repo=_env('CODEBERG_REPO'),
            codeberg_token=_env('CODEBERG_TOKEN'),
            codeberg_branch=_env('CODEBERG_BRANCH', 'main'),
            codeberg_path=_env('CODEBERG_PATH', 'wsi_mapping'),
            codeberg_url=_env('CODEBERG_URL', 'https://codeberg.org').rstrip('/'),
            harvest_time=_env('HARVEST_TIME', '02:00'),
            run_on_start=_bool('RUN_ON_START', True),
            keep_files=int(_env('KEEP_FILES', '7')),
            http_timeout=int(_env('HTTP_TIMEOUT', '600')),
            http_retries=int(_env('HTTP_RETRIES', '5')),
            max_pages=int(max_pages) if max_pages else None,
            log_level=_env('LOG_LEVEL', 'INFO').upper(),
        )
