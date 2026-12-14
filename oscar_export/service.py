"""Container entry point: harvest daily, write the zip, publish the WNM."""

from datetime import datetime, timedelta
import json
import logging
import sys
import time

from oscar_export.archive import build_archive
from oscar_export.config import ConfigError, Settings
from oscar_export.harvest import HarvestClient
from oscar_export.publish import publish
from oscar_export.report import oscar_source
from oscar_export.wigos import build_wigos, push_mapping, targets
from oscar_export.wnm import build_wnm

LOGGER = logging.getLogger('oscar_export')


def run_once(cfg: Settings) -> bool:
    client = HarvestClient(env=cfg.oscar_env, timeout=cfg.http_timeout,
                           retries=cfg.http_retries)
    result = build_archive(client, cfg.data_dir, max_pages=cfg.max_pages)
    s = result.stats
    LOGGER.info(f'{s.records} records, {s.deleted} deleted, {s.duplicates} '
                f'duplicates, {s.headers_seen}/{s.complete_list_size} headers')

    if not s.complete or cfg.max_pages is not None:
        LOGGER.error('Harvest incomplete: zip kept, WNM NOT published')
        return False

    ok = True
    message = build_wnm(result, cfg)
    LOGGER.info(f'WNM: {json.dumps(message)}')
    if not cfg.mqtt_publish:
        LOGGER.info('MQTT_PUBLISH is off: WNM not published')
    elif not cfg.mqtt_broker:
        LOGGER.warning('MQTT_PUB_BROKER not set: WNM not published')
    else:
        try:
            publish(message, cfg.topic, cfg.mqtt_broker, cfg.mqtt_username,
                    cfg.mqtt_password)
        except Exception:
            LOGGER.exception('WNM publication failed; going on')
            ok = False

    if cfg.mapping_dir:
        try:
            wigos = build_wigos(result.territories, cfg.mapping_dir, message,
                                [oscar_source(result)], result.secondaries)
        except Exception:
            LOGGER.exception('WSI station files or WIGOS YAML failed')
            return False
        for target in targets(cfg):  # each one independent of the others
            try:
                push_mapping(wigos, target, result.path.name)
            except Exception:
                LOGGER.exception(f'Push to {target.label} failed')
                ok = False
    return ok


def prune(cfg: Settings) -> None:
    zips = sorted(cfg.data_dir.glob('oscar-surface-wmdr-*.zip'), reverse=True)
    for old in zips[cfg.keep_files:]:
        LOGGER.info(f'Removing {old.name}')
        old.unlink(missing_ok=True)


def next_run(harvest_time: str, now: datetime) -> datetime:
    hh, mm = (int(x) for x in harvest_time.split(':'))
    target = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    return target if target > now else target + timedelta(days=1)


def cycle(cfg: Settings) -> None:
    try:
        run_once(cfg)
    except Exception:
        LOGGER.exception('Harvest cycle failed')
    try:
        prune(cfg)
    except Exception:
        LOGGER.exception('Removing old zips failed')


def main() -> int:
    try:
        cfg = Settings.from_env()
    except ConfigError as exc:
        print(f'Configuration error: {exc}', file=sys.stderr)
        return 2
    logging.basicConfig(level=cfg.log_level, stream=sys.stdout,
                        format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    for stale in cfg.data_dir.glob('oscar-surface-wmdr-*.zip.part'):  # killed run
        stale.unlink(missing_ok=True)

    LOGGER.info(f'centre={cfg.centre_id} topic={cfg.topic} base_url={cfg.base_url} '
                f'broker={cfg.mqtt_broker if cfg.mqtt_publish else "off"} '
                f'github={cfg.github_repo or "off"} '
                f'codeberg={cfg.codeberg_repo or "off"} harvest_time={cfg.harvest_time} '
                f'keep={cfg.keep_files} dir={cfg.data_dir}')

    if cfg.run_on_start:
        cycle(cfg)
    while True:
        now = datetime.now().astimezone()
        when = next_run(cfg.harvest_time, now)
        LOGGER.info(f'Next harvest at {when.isoformat(timespec="minutes")}')
        time.sleep(max(0, (when - datetime.now().astimezone()).total_seconds()))
        cycle(cfg)


if __name__ == '__main__':
    sys.exit(main())
