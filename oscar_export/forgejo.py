"""Push the WSI mapping files to a Codeberg (or any Forgejo / Gitea) repository,
as one commit.

Uses the Forgejo API "change files" endpoint (POST /repos/{owner}/{repo}/contents),
which writes and deletes several files in a single commit. As for GitHub, only
changed files are sent, nothing is committed when nothing changed, and the
branch must already exist.
"""

import base64
import logging
from pathlib import Path

import requests

from oscar_export.github import plan

LOGGER = logging.getLogger(__name__)

CODEBERG_URL = 'https://codeberg.org'


class Forgejo:
    def __init__(self, repo: str, token: str, base_url: str = CODEBERG_URL,
                 timeout: int = 60):
        self.repo = repo
        self.api = base_url.rstrip('/') + '/api/v1'
        self.name = base_url.rstrip('/').split('://', 1)[-1]
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update({
            'Authorization': f'token {token}',
            'Accept': 'application/json',
            'User-Agent': 'oscar-export',
        })

    def _call(self, method: str, path: str, **kwargs) -> dict:
        r = self.session.request(method, f'{self.api}/repos/{self.repo}/{path}',
                                 timeout=self.timeout, **kwargs)
        if r.status_code >= 400:
            raise RuntimeError(f'{self.name} {method} {path}: {r.status_code} '
                               f'{r.text[:300]}')
        return r.json()

    def _existing(self, branch: str) -> dict[str, str]:
        """Path -> blob sha of every file on the branch."""
        existing, page = {}, 1
        while True:
            tree = self._call('GET', f'git/trees/{branch}', params={
                'recursive': 'true', 'per_page': 1000, 'page': page})
            existing.update({e['path']: e['sha'] for e in tree.get('tree') or []
                             if e['type'] == 'blob'})
            if not tree.get('truncated'):
                return existing
            page += 1

    def push(self, folder: Path, names: tuple[str, ...], branch: str,
             subdir: str, message: str,
             remove: tuple[str, ...] = ()) -> str | None:
        """Same contract as GitHub.push."""
        existing = self._existing(branch)
        writes, deletes = plan(folder, names, subdir, existing, remove)
        if not writes and not deletes:
            LOGGER.info(f'{self.name} {self.repo}: nothing changed, no commit')
            return None
        files = []
        for path, data in writes:
            f = {'operation': 'update' if path in existing else 'create',
                 'path': path,
                 'content': base64.b64encode(data).decode('ascii')}
            if path in existing:
                f['sha'] = existing[path]
            files.append(f)
        files += [{'operation': 'delete', 'path': p, 'sha': existing[p]}
                  for p in deletes]
        result = self._call('POST', 'contents', json={
            'branch': branch, 'message': message, 'files': files})
        commit = (result.get('commit') or {}).get('sha', '')
        LOGGER.info(f'{self.name} {self.repo}: commit {commit[:10]} on {branch} '
                    f'({len(writes)} written, {len(deletes)} deleted)')
        return commit
