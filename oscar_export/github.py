"""Push the WSI mapping files to a GitHub repository, as one commit.

Uses the GitHub REST API (git database endpoints), so the image needs no git.
Only files whose content changed are uploaded; when nothing changed, no commit
is made. The branch must already exist (create the repository with a README).
"""

import base64
import hashlib
import logging
from pathlib import Path

import requests

LOGGER = logging.getLogger(__name__)

API = 'https://api.github.com'
DEFAULT_PATH = 'wsi_mapping'
# Files that earlier versions published directly in wigos/ or in the mapping
# folder, before reference/ and results/
_OLD_NAMES = ('wnm_latest.json', 'wsi_territory.csv', 'wigos_nodes_wsi.yml',
              'wsi_harvest_report.md', 'runs.csv', 'Countries_WIGOS_Nodes.csv',
              'Territory_Name_Mapping.csv', 'iso_codes.json', 'wigos_config.json',
              'WIGOS_data_issues.md')


def obsolete_paths(subdir: str, current: tuple[str, ...] = ()) -> tuple[str, ...]:
    """Repository paths of earlier versions to delete when still there
    (``current``: the paths, relative to subdir, published now)."""
    subdir = subdir.strip('/')
    at = lambda n: f'{subdir}/{n}' if subdir else n
    keep = {at(n) for n in current}
    old = {f'wigos/{n}' for n in _OLD_NAMES} | {at(n) for n in _OLD_NAMES}
    return tuple(sorted(old - keep))


def plan(folder: Path, names: tuple[str, ...], subdir: str,
         existing: dict[str, str], remove: tuple[str, ...]
         ) -> tuple[list[tuple[str, bytes]], list[str]]:
    """Files to write (path, content) and paths to delete, given the
    repository's current blob ids (``existing``: path -> sha)."""
    subdir = subdir.strip('/')
    writes = []
    for name in names:
        if not (folder / name).exists():  # e.g. no WNM in an offline run
            continue
        data = (folder / name).read_bytes()
        path = f'{subdir}/{name}' if subdir else name
        if existing.get(path) != git_blob_sha(data):
            writes.append((path, data))
    deletes = [p for p in remove if p in existing]
    return writes, deletes


def git_blob_sha(data: bytes) -> str:
    """The id git gives this content (same as ``git hash-object``)."""
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


class GitHub:
    def __init__(self, repo: str, token: str, timeout: int = 60):
        self.repo = repo
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update({
            'Authorization': f'Bearer {token}',
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'oscar-export',
        })

    def _call(self, method: str, path: str, **kwargs) -> dict:
        r = self.session.request(method, f'{API}/repos/{self.repo}/{path}',
                                 timeout=self.timeout, **kwargs)
        if r.status_code >= 400:
            raise RuntimeError(f'GitHub {method} {path}: {r.status_code} '
                               f'{r.text[:300]}')
        return r.json()

    def push(self, folder: Path, names: tuple[str, ...], branch: str,
             subdir: str, message: str,
             remove: tuple[str, ...] = ()) -> str | None:
        """Commit ``folder/<name>`` as ``subdir/<name>`` on ``branch``, and
        delete the repository paths in ``remove`` that exist.

        Returns the new commit sha, or None when nothing changed.
        """
        head = self._call('GET', f'git/ref/heads/{branch}')['object']['sha']
        base_tree = self._call('GET', f'git/commits/{head}')['tree']['sha']
        existing = {e['path']: e['sha'] for e in self._call(
            'GET', f'git/trees/{base_tree}', params={'recursive': '1'})['tree']
            if e['type'] == 'blob'}

        writes, deletes = plan(folder, names, subdir, existing, remove)
        if not writes and not deletes:
            LOGGER.info(f'GitHub {self.repo}: nothing changed, no commit')
            return None
        entries = []
        for path, data in writes:
            blob = self._call('POST', 'git/blobs', json={
                'content': base64.b64encode(data).decode('ascii'),
                'encoding': 'base64'})['sha']
            entries.append({'path': path, 'mode': '100644', 'type': 'blob',
                            'sha': blob})
        entries += [{'path': p, 'mode': '100644', 'type': 'blob', 'sha': None}
                    for p in deletes]

        tree = self._call('POST', 'git/trees', json={
            'base_tree': base_tree, 'tree': entries})['sha']
        commit = self._call('POST', 'git/commits', json={
            'message': message, 'tree': tree, 'parents': [head]})['sha']
        self._call('PATCH', f'git/refs/heads/{branch}', json={'sha': commit})
        LOGGER.info(f'GitHub {self.repo}: commit {commit[:10]} on {branch} '
                    f'({len(writes)} written, {len(deletes)} deleted)')
        return commit
