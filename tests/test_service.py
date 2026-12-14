from datetime import datetime, timezone
from pathlib import Path

from oscar_export import service
from oscar_export.archive import ArchiveResult
from oscar_export.config import Settings
from oscar_export.harvest import HarvestStats


def _setup(monkeypatch, tmp_path, **env):
    for k, v in {'DATA_DIR': str(tmp_path), 'MQTT_PUB_BROKER': 'mqtt://broker',
                 'CENTRE_ID': 'xx-example-oscar', 'BASE_URL': 'https://data.example.org',
                 'GITHUB_REPO': 'owner/repo', 'GITHUB_TOKEN': 't',
                 'CODEBERG_REPO': 'owner/repo', 'CODEBERG_TOKEN': 't', **env}.items():
        monkeypatch.setenv(k, v)
    stats = HarvestStats(headers_seen=10, complete_list_size=10)
    result = ArchiveResult(Path(tmp_path) / 'oscar-surface-wmdr-x.zip', 1, 'h',
                           datetime(2026, 12, 13, tzinfo=timezone.utc), stats)
    monkeypatch.setattr(service, 'build_archive', lambda *a, **k: result)
    calls = []
    monkeypatch.setattr(service, 'build_wigos',
                        lambda t, d, wnm, sources, secondaries: calls.append(('wigos', wnm['links'][0]['href'])) or 'w')
    monkeypatch.setattr(service, 'push_mapping', lambda w, t, h: calls.append(t.label.lower()))
    return calls


def test_failed_mqtt_publish_does_not_stop_the_run(monkeypatch, tmp_path):
    calls = _setup(monkeypatch, tmp_path)

    def broken(*a, **k):
        raise RuntimeError('broker down')
    monkeypatch.setattr(service, 'publish', broken)

    assert service.run_once(Settings.from_env()) is False
    assert calls == [('wigos', 'https://data.example.org/oscar-surface-wmdr-x.zip'), 'github', 'codeberg']


def test_mqtt_publish_off(monkeypatch, tmp_path):
    calls = _setup(monkeypatch, tmp_path, MQTT_PUBLISH='false')
    sent = []
    monkeypatch.setattr(service, 'publish', lambda *a, **k: sent.append(a))

    assert service.run_once(Settings.from_env()) is True
    assert sent == [] and calls[0][0] == 'wigos' and calls[1:] == ['github', 'codeberg']


def test_failed_github_push_does_not_stop_codeberg(monkeypatch, tmp_path):
    calls = _setup(monkeypatch, tmp_path, MQTT_PUBLISH='false')

    def push(w, t, h):
        calls.append(t.label)
        if t.label == 'GitHub':
            raise RuntimeError('401')
    monkeypatch.setattr(service, 'push_mapping', push)
    assert service.run_once(Settings.from_env()) is False
    assert calls[1:] == ['GitHub', 'Codeberg']


def test_only_listed_repositories(monkeypatch, tmp_path):
    from oscar_export.wigos import targets
    for k in ('GITHUB_REPO', 'CODEBERG_REPO'):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv('CENTRE_ID', 'x'); monkeypatch.setenv('BASE_URL', 'https://x')
    assert targets(Settings.from_env()) == []
    monkeypatch.setenv('CODEBERG_REPO', 'o/r')
    t = targets(Settings.from_env())
    assert [x.label for x in t] == ['Codeberg'] and t[0].path == 'wsi_mapping'
    assert t[0].url == 'https://codeberg.org'
