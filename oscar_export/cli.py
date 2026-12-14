"""One-shot command line: harvest once, write the zip, print the WNM
(and publish it with --publish).

WNM fields (centre id, base URL, topic, broker...) come from the same
environment variables as the container (see oscar_export/config.py).
"""

import argparse
import json
import dataclasses
import logging
from pathlib import Path
import sys

from oscar_export.archive import build_archive
from oscar_export.config import ConfigError, Settings
from oscar_export.harvest import HarvestClient
from oscar_export.publish import publish
from oscar_export.report import oscar_source
from oscar_export.wigos import build_wigos, push_mapping, targets
from oscar_export.wnm import build_wnm


def main(argv=None) -> int:
    try:
        cfg = Settings.from_env()
    except ConfigError as exc:
        print(f'Configuration error: {exc}', file=sys.stderr)
        return 2
    p = argparse.ArgumentParser(
        description='Harvest all OSCAR/Surface records into a zip and '
                    'write a WIS2 Notification Message for it.')
    p.add_argument('-o', '--output-dir', type=Path, default=Path('output'))
    p.add_argument('--env', choices=['prod', 'depl'], default=cfg.oscar_env)
    p.add_argument('--timeout', type=int, default=cfg.http_timeout,
                   help='per-page HTTP timeout in seconds (pages are ~20 MB)')
    p.add_argument('--retries', type=int, default=cfg.http_retries)
    p.add_argument('--max-pages', type=int,
                   help='testing only: stop after N pages (no WNM)')
    p.add_argument('--force-wnm', action='store_true',
                   help='produce the WNM even if the harvest looks incomplete')
    p.add_argument('--mapping-dir', type=Path,
                   help='folder for the WSI mapping files '
                        '(default: <output-dir>/wsi_mapping)')
    p.add_argument('--no-mapping', action='store_true',
                   help='do not write the WSI mapping files')
    p.add_argument('--push-github', action='store_true',
                   help='commit the WSI mapping files to GITHUB_REPO (GITHUB_* env)')
    p.add_argument('--push-codeberg', action='store_true',
                   help='commit the WSI mapping files to CODEBERG_REPO (CODEBERG_* env)')
    p.add_argument('--publish', action='store_true',
                   help='publish the WNM to MQTT_PUB_BROKER')
    p.add_argument('-v', '--verbosity', default=cfg.log_level,
                   choices=['DEBUG', 'INFO', 'WARNING', 'ERROR'])
    args = p.parse_args(argv)

    logging.basicConfig(level=args.verbosity,
                        format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    log = logging.getLogger('oscar_export')

    client = HarvestClient(env=args.env, timeout=args.timeout,
                           retries=args.retries)
    result = build_archive(client, args.output_dir, max_pages=args.max_pages)
    s = result.stats
    log.info(f'{s.records} records, {s.deleted} deleted, {s.duplicates} '
             f'duplicates, {s.headers_seen}/{s.complete_list_size} headers, '
             f'{s.pages} pages')

    complete = s.complete and args.max_pages is None
    if not complete and not args.force_wnm:
        log.error('Harvest incomplete: zip kept, no WNM and no WIGOS YAML '
                  '(use --force-wnm to override)')
        return 2

    message = build_wnm(result, dataclasses.replace(cfg, oscar_env=args.env))
    print(json.dumps(message, indent=2))

    if complete and not args.no_mapping:
        wigos = build_wigos(result.territories,
                            args.mapping_dir or args.output_dir / 'wsi_mapping', message,
                            [oscar_source(result)], result.secondaries)
        wanted = {'GitHub': args.push_github, 'Codeberg': args.push_codeberg}
        found = {t.label: t for t in targets(cfg)}
        for label in [k for k, v in wanted.items() if v]:
            if label not in found:
                log.error(f'--push-{label.lower()} given but '
                          f'{label.upper()}_REPO is not set')
                return 2
            try:
                push_mapping(wigos, found[label], result.path.name)
            except Exception as exc:
                log.error(f'Push to {label} failed: {exc}')
                return 1

    if args.publish:
        if not cfg.mqtt_broker:
            log.error('--publish given but MQTT_PUB_BROKER is not set')
            return 2
        try:
            publish(message, cfg.topic, cfg.mqtt_broker, cfg.mqtt_username,
                    cfg.mqtt_password)
        except Exception as exc:
            log.error(f'WNM publication failed: {exc}')
            return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
