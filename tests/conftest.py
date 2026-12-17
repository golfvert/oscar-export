import pytest

from oscar_export import wigos


@pytest.fixture(autouse=True)
def no_scripps_api(monkeypatch):
    """Tests never call the OceanOPS API: the Scripps list comes from the
    saved copy (the built-in one in a new mapping folder)."""
    def offline():
        raise OSError('no network in tests')
    monkeypatch.setattr(wigos, 'fetch_scripps', offline)
