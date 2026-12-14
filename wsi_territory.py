"""Offline run of the WIGOS step on an already harvested folder of XML files.

The harvest does this by itself (oscar_export/wigos.py). This script redoes it
from files on disk, e.g. an unzipped harvest:

    python3 wsi_territory.py <xml_dir> <mapping_dir>

Reads <mapping_dir>/reference/ (missing files: the built-in ones) and writes
<mapping_dir>/results/: wsi_territory.csv, wsi_issuer.csv, wigos_nodes_wsi.yml,
wsi_harvest_report.md, runs.csv, verify_results.csv. The WSI is the file name
without .xml.
"""
import logging
import sys
from pathlib import Path

from lxml import etree

from oscar_export.wigos import build_wigos, secondary_wsis, territory_code


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    logging.basicConfig(level='INFO', format='%(levelname)s %(name)s: %(message)s')
    territories, secondaries = {}, {}
    for f in sorted(src.glob('*.xml')):
        root = etree.parse(str(f)).getroot()
        territories[f.stem] = territory_code(root)
        if sec := secondary_wsis(root):
            secondaries[f.stem] = sec
    result = build_wigos(territories, out, secondaries=secondaries)
    sys.exit(0 if result.verified else 1)


if __name__ == '__main__':
    main()
