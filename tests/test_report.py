from datetime import datetime, timezone

from oscar_export.report import (Previous, Source, changes_section, read_runs,
                                 append_run, read_csv_territories,
                                 sources_section, summary_counts)


def _source():
    return Source('oscar-surface', 'OSCAR/Surface (WMO)', 'OAI-PMH 2.0, ListRecords',
                  'https://oscar.wmo.int/oai/provider', 'WMDR 2017', 'prod',
                  datetime(2026, 12, 14, 1, 0, tzinfo=timezone.utc),
                  datetime(2026, 12, 14, 1, 10, tzinfo=timezone.utc),
                  62466, 322, 62788, 62788, True, 'x.zip')


def test_sources_table():
    text = sources_section([_source()])
    assert '`https://oscar.wmo.int/oai/provider`' in text
    assert '2026-12-14 01:00 → 2026-12-14 01:10' in text
    assert 'yes (62,788 / 62,788)' in text
    assert 'offline' in sources_section([])


def test_changes():
    prev = Previous({'0-1-0-A': 'AAA', '0-1-0-B': 'BBB'}, {'n1': ['p']},
                    {'run_utc': 'r', 'outputs': 'o', 'wsis_kept': '2'})
    text = changes_section(prev, {'0-1-0-A': 'CCC', '0-1-0-C': 'AAA'},
                           {'n1': ['p', 'q'], 'n2': []}, {'wsis_kept': '2'})
    assert '`0-1-0-C` (AAA)' in text            # added
    assert '`0-1-0-B` (BBB)' in text            # removed
    assert '`0-1-0-A`: AAA → CCC' in text       # territory changed
    assert 'Nodes added (1)' in text and 'Nodes with changed patterns (1)' in text


def test_first_run():
    assert 'No previous run' in changes_section(Previous({}, {}, None), {}, {}, {})


def test_runs_csv(tmp_path):
    append_run(tmp_path, {'run_utc': 'a', 'wsis_kept': '1'})
    append_run(tmp_path, {'run_utc': 'b', 'wsis_kept': '2'})
    rows = read_runs(tmp_path / 'runs.csv')
    assert [r['run_utc'] for r in rows] == ['a', 'b'] and rows[1]['wsis_kept'] == '2'


def test_summary_counts():
    report = ('| Nodes written to YAML | 203 |\n'
              '| Territories without node centre-id (stations not in YAML) | 16 (157 stations) |\n')
    c = summary_counts(report)
    assert c['nodes'] == '203' and c['territories_without_node'] == '16'


def test_read_csv_territories_both_separators(tmp_path):
    new, old = tmp_path / 'new.csv', tmp_path / 'old.csv'
    new.write_text('wigos_id_tx,territory\n0-20000-0-40904,AFG\n')
    old.write_text('WIGOS_ID_TX;TERRITORY\n0-20000-0-40904;AFG\n')
    assert read_csv_territories(new) == read_csv_territories(old) == {'0-20000-0-40904': 'AFG'}


def test_read_csv_with_secondary_columns(tmp_path):
    p = tmp_path / 'wsi_issuer.csv'
    p.write_text('wigos_id_tx,issuer,secondary_1\n0-604-1-1,gaw,0-20008-0-MPO\n')
    assert read_csv_territories(p) == {'0-604-1-1': 'gaw'}


def test_read_yaml_nodes_both_formats(tmp_path):
    from oscar_export.report import read_yaml_nodes
    new, old = tmp_path / 'new.yml', tmp_path / 'old.yml'
    new.write_text("hu-met-wigos:\n  territory: 'hun'\n  wsi-patterns:\n    accept:\n"
                   "      - '^0-348-4-.*$'\n    reject:\n      - '^0-348-4-1$'\n")
    old.write_text("hu-met-wigos:\n  territory: 'hun'\n  wsi_patterns:\n"
                   "    - '^0-348-4-.*$'\n")
    assert read_yaml_nodes(new) == {'hu-met-wigos': ["'^0-348-4-.*$'", "!'^0-348-4-1$'"]}
    assert read_yaml_nodes(old) == {'hu-met-wigos': ["'^0-348-4-.*$'"]}
