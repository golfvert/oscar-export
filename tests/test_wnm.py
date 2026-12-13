from datetime import datetime, timezone
from pathlib import Path

from oscar_export.archive import ArchiveResult
from oscar_export.config import Settings
from oscar_export.harvest import HarvestStats
from oscar_export.wnm import build_wnm


def test_wnm_content(monkeypatch):
    monkeypatch.setenv('CENTRE_ID', 'xx-example-oscar')
    monkeypatch.setenv('BASE_URL', 'https://data.example.org/oscar/')
    cfg = Settings.from_env()
    name = 'oscar-surface-wmdr-20261211T135658Z.zip'
    result = ArchiveResult(Path('/log') / name, 1234, 'abc==',
                           datetime(2026, 12, 11, 13, 56, 58, tzinfo=timezone.utc),
                           HarvestStats())
    msg = build_wnm(result, cfg)
    props = msg['properties']

    assert props['cache'] is False
    assert props['datetime'] == '2026-12-11T13:56:58Z'
    assert props['data_id'] == f'xx-example-oscar/metadata/{name}'
    assert props['integrity'] == {'method': 'sha512', 'value': 'abc=='}
    assert msg['links'] == [{
        'href': f'https://data.example.org/oscar/{name}',
        'rel': 'canonical', 'type': 'application/zip', 'length': 1234}]


def test_centre_id_and_base_url_are_required(monkeypatch):
    import pytest
    from oscar_export.config import ConfigError
    monkeypatch.delenv('CENTRE_ID', raising=False)
    monkeypatch.setenv('BASE_URL', 'https://data.example.org')
    with pytest.raises(ConfigError, match='CENTRE_ID'):
        Settings.from_env()
    monkeypatch.setenv('CENTRE_ID', 'xx-example-oscar')
    monkeypatch.delenv('BASE_URL')
    with pytest.raises(ConfigError, match='BASE_URL'):
        Settings.from_env()
