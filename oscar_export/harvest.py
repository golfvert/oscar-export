"""Full OAI-PMH harvest of OSCAR/Surface built on pyoscar's OSCARClient.

pyoscar's own ``OSCARClient.harvest_records`` pairs identifiers and metadata
with ``zip(findall(identifier), findall(record))``. OSCAR's OAI feed contains
deleted records (header only, no metadata), so on any page mixing deleted and
live records that pairing shifts and records get saved under the wrong WIGOS
identifier. It also has no timeout or retry, which matters for a harvest of
~200 pages of ~20 MB each. ``HarvestClient`` overrides just that method.
"""

from dataclasses import dataclass, field
import logging
import time
from typing import Iterator

from lxml import etree
from pyoscar import OSCARClient
import requests

LOGGER = logging.getLogger(__name__)

OAI_NS = 'http://www.openarchives.org/OAI/2.0/'
WMDR_NS = 'http://def.wmo.int/wmdr/2017'
NS = {'oai': OAI_NS, 'wmdr': WMDR_NS}


@dataclass
class Record:
    identifier: str
    datestamp: str
    element: etree._Element


@dataclass
class Page:
    records: list[Record]
    deleted: list[str]
    resumption_token: str | None
    complete_list_size: int | None
    headers_seen: int


@dataclass
class HarvestStats:
    pages: int = 0
    headers_seen: int = 0
    records: int = 0
    deleted: int = 0
    duplicates: int = 0
    complete_list_size: int | None = None
    deleted_ids: list[str] = field(default_factory=list)

    @property
    def complete(self) -> bool:
        return (self.complete_list_size is not None
                and self.headers_seen == self.complete_list_size)


class OAIError(RuntimeError):
    pass


def parse_page(content: bytes) -> Page:
    """Parse one ListRecords response, pairing each header with its own
    metadata (never by position across the page)."""

    root = etree.fromstring(content)

    error = root.find('oai:error', NS)
    if error is not None:
        code = error.get('code')
        if code == 'noRecordsMatch':
            return Page([], [], None, 0, 0)
        raise OAIError(f'OAI error {code}: {(error.text or "").strip()}')

    list_records = root.find('oai:ListRecords', NS)
    if list_records is None:
        raise OAIError('Response has neither ListRecords nor error')

    records, deleted, headers_seen = [], [], 0
    for rec in list_records.findall('oai:record', NS):
        header = rec.find('oai:header', NS)
        identifier = header.findtext('oai:identifier', namespaces=NS).strip()
        datestamp = (header.findtext('oai:datestamp', namespaces=NS) or '').strip()
        headers_seen += 1

        if header.get('status') == 'deleted':
            deleted.append(identifier)
            continue

        wmdr = rec.find('oai:metadata/wmdr:WIGOSMetadataRecord', NS)
        if wmdr is None:
            LOGGER.warning(f'Record {identifier} has no WMDR metadata; skipped')
            deleted.append(identifier)
            continue
        records.append(Record(identifier, datestamp, wmdr))

    rt = list_records.find('oai:resumptionToken', NS)
    token, size = None, None
    if rt is not None:
        token = (rt.text or '').strip() or None  # empty token = last page
        if rt.get('completeListSize'):
            size = int(rt.get('completeListSize'))

    return Page(records, deleted, token, size, headers_seen)


class HarvestClient(OSCARClient):
    """pyoscar OSCARClient with a robust full-harvest."""

    def __init__(self, env: str = 'prod', timeout: int = 600,
                 retries: int = 5, backoff: float = 30.0):
        super().__init__(env=env, timeout=timeout)
        self.retries = retries
        self.backoff = backoff
        self.session = requests.Session()
        self.session.headers.update(self.headers)

    def _fetch_page(self, params: dict) -> Page:
        last_exc = None
        for attempt in range(1, self.retries + 1):
            try:
                response = self.session.get(self.harvest_url, params=params,
                                            timeout=self.timeout)
                LOGGER.debug(f'Request: {response.url} -> {response.status_code}')
                response.raise_for_status()
                return parse_page(response.content)
            except (requests.RequestException, etree.XMLSyntaxError,
                    OAIError) as exc:
                last_exc = exc
                wait = self.backoff * attempt
                LOGGER.warning(f'Page fetch failed (attempt {attempt}/'
                               f'{self.retries}): {exc}; retrying in {wait:.0f}s')
                if attempt < self.retries:
                    time.sleep(wait)
        raise RuntimeError(f'Giving up after {self.retries} attempts') from last_exc

    def harvest_records(self, max_pages: int | None = None,
                        stats: HarvestStats | None = None) -> Iterator[Record]:
        """Yield every live WMDR record. Updates ``stats`` as it goes."""

        stats = stats if stats is not None else HarvestStats()
        params = {'verb': 'ListRecords', 'metadataPrefix': 'wmdr'}

        while True:
            page = self._fetch_page(params)
            stats.pages += 1
            stats.headers_seen += page.headers_seen
            stats.deleted += len(page.deleted)
            stats.deleted_ids.extend(page.deleted)
            if page.complete_list_size is not None:
                stats.complete_list_size = page.complete_list_size

            LOGGER.info(f'Page {stats.pages}: {len(page.records)} live, '
                        f'{len(page.deleted)} deleted '
                        f'({stats.headers_seen}/{stats.complete_list_size})')

            yield from page.records

            if page.resumption_token is None:
                break
            if max_pages is not None and stats.pages >= max_pages:
                LOGGER.warning(f'Stopping after {max_pages} pages (--max-pages)')
                break
            params = {'verb': 'ListRecords',
                      'resumptionToken': page.resumption_token}
