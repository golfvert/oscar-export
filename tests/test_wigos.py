from pathlib import Path
import re
import shutil

from lxml import etree
import pytest

from oscar_export.harvest import parse_page
import json

from oscar_export.wigos import (build_wigos, check_scripps, issuer_of, keep,
                                scripps_list, secondary_wsis, station_csv,
                                territory_code)

FIXTURE = Path(__file__).parent / 'data' / 'mixed_page.xml'

RECORD = '''<wmdr:WIGOSMetadataRecord xmlns:wmdr="http://def.wmo.int/wmdr/2017"
  xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:xlink="http://www.w3.org/1999/xlink">
 <wmdr:territory><wmdr:Territory>
  <wmdr:territoryName xlink:href="http://codes.wmo.int/wmdr/TerritoryName/{old}"/>
  <wmdr:validPeriod><gml:TimePeriod><gml:beginPosition>2001-01-01</gml:beginPosition>
   <gml:endPosition>2020-01-01</gml:endPosition></gml:TimePeriod></wmdr:validPeriod>
 </wmdr:Territory></wmdr:territory>
 <wmdr:territory><wmdr:Territory>
  <wmdr:territoryName xlink:href="http://codes.wmo.int/wmdr/TerritoryName/{new}"/>
  <wmdr:validPeriod><gml:TimePeriod><gml:beginPosition>1990-01-01</gml:beginPosition>
   <gml:endPosition/></gml:TimePeriod></wmdr:validPeriod>
 </wmdr:Territory></wmdr:territory>
</wmdr:WIGOSMetadataRecord>'''


def test_current_territory_wins():
    el = etree.fromstring(RECORD.format(old='SCG', new='SRB'))
    assert territory_code(el) == 'SRB'


def test_every_harvested_record_has_a_territory():
    page = parse_page(FIXTURE.read_bytes())
    codes = [territory_code(r.element) for r in page.records]
    assert codes and all(codes)


def test_keep():
    assert keep('0-20000-0-40904', 'AFG')
    assert keep('0-22000-0-ABC', 'USA')    # 2200x: kept, goes to an issuer
    assert not keep('NaN-NaN-NaN-undefined', 'ZAF')
    assert not keep('0-20000-0-1', 'inapplicable')
    assert not keep('0-20000-0-1', None)


FACILITY = '''<wmdr:WIGOSMetadataRecord xmlns:wmdr="http://def.wmo.int/wmdr/2017"
  xmlns:gml="http://www.opengis.net/gml/3.2">
 <wmdr:facility><wmdr:ObservingFacility>
  <gml:identifier codeSpace="{ids}">{ids}</gml:identifier>
 </wmdr:ObservingFacility></wmdr:facility>
</wmdr:WIGOSMetadataRecord>'''


def test_secondary_wsis():
    el = etree.fromstring(FACILITY.format(
        ids='0-604-1-16483404,0-20008-0-MPO,0-604-1-84618'))
    assert secondary_wsis(el) == ['0-20008-0-MPO', '0-604-1-84618']
    assert secondary_wsis(etree.fromstring(FACILITY.format(ids='0-20000-0-1'))) == []


def test_issuer_primary_or_secondary():
    assert issuer_of('0-20008-0-FKL', []) == 'gaw'
    assert issuer_of('0-348-4-16307', ['0-20008-0-HUN']) == 'gaw'
    assert issuer_of('0-348-4-1', ['0-348-0-1']) is None
    assert issuer_of('0-578-20008-1', []) is None   # 20008 as issue number
    assert issuer_of('0-840-0-CAR', []) == 'gaw'           # country code, 3 letters
    assert issuer_of('0-70-0-Rat', []) == 'gaw'            # 2-digit code, any case
    assert issuer_of('0-1-1-1', ['0-250-0-OPE']) == 'gaw'  # as secondary
    assert issuer_of('0-300-1-kos', []) is None            # issue number 1
    assert issuer_of('0-840-0-ABCD', []) is None           # 4 letters


def test_issuer_scripps_list_then_oceanops():
    lists = {'scripps': {'0-22000-0-1', '0-22000-1-2'}}
    assert issuer_of('0-22000-0-1', [], lists) == 'scripps'
    assert issuer_of('0-22000-0-3', [], lists) == 'oceanops'
    assert issuer_of('0-22009-7-X', [], lists) == 'oceanops'
    assert issuer_of('0-22010-0-1', [], lists) is None
    assert issuer_of('0-840-1-1', ['0-22000-1-2'], lists) == 'scripps'
    assert issuer_of('0-22000-0-1', []) == 'oceanops'     # no list given


SCRIPPS = {'centreId': 'us-ucsd-scripps-ldl', 'updatedAt': '2026-12-17T00:00:00Z',
           'count': 2, 'wigosIds': ['0-22000-0-1', '0-22000-1-2']}


def test_check_scripps():
    assert check_scripps(SCRIPPS) is None
    assert 'count' in check_scripps(SCRIPPS | {'count': 3})
    assert 'issuer' in check_scripps(SCRIPPS | {'count': 1, 'wigosIds': ['0-20000-0-1']})
    assert check_scripps(SCRIPPS | {'wigosIds': [], 'count': 0}) == 'empty list'
    assert check_scripps([]) is not None


def test_scripps_list_saved_and_fallback(tmp_path):
    path = tmp_path / 'Scripps_WSIs.json'
    got = scripps_list(path, lambda: SCRIPPS)
    assert got.wsis == set(SCRIPPS['wigosIds']) and 'API' in got.source
    saved = path.read_text()
    scripps_list(path, lambda: SCRIPPS | {'updatedAt': 'later'})
    assert path.read_text() == saved          # same list: file not rewritten
    def down():
        raise OSError('down')
    got = scripps_list(path, down)
    assert got.wsis == set(SCRIPPS['wigosIds']) and 'saved copy' in got.source
    path.write_text(json.dumps(SCRIPPS | {'count': 5}))
    with pytest.raises(RuntimeError):
        scripps_list(path, down)


def test_station_csv_secondary_columns():
    text = station_csv('issuer', [('0-20008-0-A', 'gaw', []),
                                  ('0-604-1-1', 'gaw', ['0-20008-0-B', '0-604-1-2'])])
    assert text.splitlines() == [
        'wigos_id_tx,issuer,secondary_1,secondary_2',
        '0-20008-0-A,gaw,,',
        '0-604-1-1,gaw,0-20008-0-B,0-604-1-2']
    assert station_csv('territory', []) == 'wigos_id_tx,territory\n'


def _yaml(path):
    nodes, cur, sec = {}, None, None
    for line in path.read_text().splitlines():
        if line and line[0] not in ' #':
            cur = nodes[line[:-1]] = {'accept': [], 'reject': []}
        elif line.startswith('  territory:'):
            cur['territory'] = line.split(': ', 1)[1]
        elif line.strip() in ('accept:', 'reject:'):
            sec = line.strip()[:-1]
        elif line.startswith('      - '):
            cur[sec].append(line[9:-1])
    return nodes


@pytest.mark.skipif(not shutil.which('node'), reason='needs Node.js')
def test_build_wigos_issuer_reject_and_override(tmp_path):
    territories = {
        '0-348-4-1': 'HUN', '0-348-4-16307': 'HUN',   # 2nd one: GAW by secondary
        '0-20008-0-FKL': 'GRC', '0-300-0-1': 'GRC',
        '0-40-0-1': 'AUT', '0-40-0-2': 'AUT',
        '0-20008-0-CHG': 'TWN',                       # Taiwan's only station is GAW
        '0-40-0-ABC': 'AUT',                          # GAW: 3-letter local ID
    }
    secondaries = {'0-348-4-16307': ['0-20008-0-HUN'],
                   '0-20008-0-FKL': ['0-20008-0-FIK']}
    folder = tmp_path / 'wsi_mapping'
    (folder / 'reference').mkdir(parents=True)
    (folder / 'reference' / 'WSI_Node_Overrides.csv').write_text(
        'wsi_pattern,wis2_node_wigos,reason,source,date\n'
        '^0-40-0-2$,hu-met-wigos,test,test,2026-12-14\n')
    result = build_wigos(territories, folder, secondaries=secondaries)
    assert result.verified and result.issuer_rows == 4

    res = folder / 'results'
    issuer = (res / 'wsi_issuer.csv').read_text().splitlines()
    assert issuer[0] == 'wigos_id_tx,issuer,secondary_1'
    assert '0-348-4-16307,gaw,0-20008-0-HUN' in issuer
    assert '0-20008-0-FKL' not in (res / 'wsi_territory.csv').read_text()

    nodes = _yaml(res / 'wigos_nodes_wsi.yml')
    gaw = nodes['int-wmo-gaw-wigos']
    assert gaw['territory'] == 'null'
    assert '^0-20008-0-.*$' in gaw['accept']
    hu = nodes['hu-met-wigos']
    assert '^0-348-4-.*$' in hu['accept'] and '^0-348-4-16307$' in hu['reject']
    assert '^0-40-0-2$' in hu['accept']                 # override
    at_reject = nodes['at-geosphere-wigos']['reject']
    assert '^0-40-0-2$' in at_reject and '^0-40-0-ABC$' in at_reject
    assert '^0-40-0-ABC$' in gaw['accept']
    assert not any('20008' in p for n, v in nodes.items() if n != 'int-wmo-gaw-wigos'
                   for p in v['accept'])
    assert nodes['tw-cwa-wigos']['accept'] == ['^0-158-.*$']   # node kept
    assert set(p.split('/', 1)[0] for p in result.files) == {'reference', 'results'}
    assert 'reference/Scripps_WSIs.json' in result.files


@pytest.mark.skipif(not shutil.which('node'), reason='needs Node.js')
def test_build_wigos_scripps_and_oceanops(tmp_path):
    ids = [f'0-22000-{i % 3}-{1000000 + i}' for i in range(400)]   # long list
    api = {'centreId': 'us-ucsd-scripps-ldl', 'updatedAt': 'x',
           'count': len(ids), 'wigosIds': ids}
    territories = {ids[0]: 'USA', '0-22000-0-77': 'USA', '0-22005-2-A': None,
                   '0-40-0-1': 'AUT'}
    wmo = [f'0-20000-0-{10000 + 7 * i}' for i in range(200)]     # long exact list
    territories |= {w: 'AUT' for w in wmo}
    folder = tmp_path / 'wsi_mapping'
    result = build_wigos(territories, folder, fetch=lambda: api)
    assert result.verified and result.issuer_rows == 3 and result.skipped == 0
    issuer = (folder / 'results' / 'wsi_issuer.csv').read_text()
    assert f'{ids[0]},scripps' in issuer and '0-22000-0-77,oceanops' in issuer
    nodes = _yaml(folder / 'results' / 'wigos_nodes_wsi.yml')
    scripps, ocean = nodes['us-ucsd-scripps-ldl-wigos'], nodes['org-oceanops-wigos']
    assert scripps['territory'] == ocean['territory'] == 'null'
    assert ocean['accept'] == ['^0-2200[0-9]-.*$']
    assert ocean['reject'] == scripps['accept'] and len(scripps['accept']) > 1
    assert max(len(p) for p in scripps['accept']) <= 256
    assert not any('.*' in p for p in scripps['accept'])
    rx = [re.compile(p) for p in scripps['accept']]
    assert all(any(r.match(w) for r in rx) for w in ids)
    assert not any(r.match('0-22000-0-77') for r in rx)
    at = [p for p in nodes['at-geosphere-wigos']['accept'] if p.startswith('^0-20000-')]
    assert len(at) > 1
    assert all(any(re.match(p, w) for p in at) for w in wmo)
    assert max(len(p) for n in nodes.values() for p in n['accept'] + n['reject']) <= 256
