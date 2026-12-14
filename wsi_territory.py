"""Offline run of the WIGOS step on an already harvested folder of XML files.

The harvest does this by itself (oscar_export/wigos.py). This script redoes it
from files on disk, e.g. an unzipped harvest:

    python3 wsi_territory.py <xml_dir> <mapping_dir>

Writes in <mapping_dir>: wsi_territory.csv, wigos_nodes_wsi.yml,
wsi_harvest_report.md, runs.csv, verify_results.csv. The WSI is the file name without .xml.
"""
import logging
import sys
from pathlib import Path

from lxml import etree

from oscar_export.wigos import build_wigos, territory_code


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    logging.basicConfig(level='INFO', format='%(levelname)s %(name)s: %(message)s')
    territories = {f.stem: territory_code(etree.parse(str(f)).getroot())
                   for f in sorted(src.glob('*.xml'))}
    result = build_wigos(territories, out)
    sys.exit(0 if result.verified else 1)


if __name__ == '__main__':
    main()
