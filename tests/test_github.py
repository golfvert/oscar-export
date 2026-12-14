from oscar_export.github import GitHub, git_blob_sha


def test_git_blob_sha_matches_git():
    # git hash-object of "hello\n"
    assert git_blob_sha(b'hello\n') == 'ce013625030ba8dba906f756967f9e9ca394464a'


class FakeGitHub(GitHub):
    def __init__(self, existing):
        super().__init__('owner/repo', 'token')
        self.existing, self.calls = existing, []

    def _call(self, method, path, **kwargs):
        self.calls.append((method, path))
        if path.startswith('git/ref/'):
            return {'object': {'sha': 'head'}}
        if path.startswith('git/commits/'):
            return {'tree': {'sha': 'tree0'}}
        if path.startswith('git/trees/'):
            return {'tree': [{'path': p, 'sha': s, 'type': 'blob'}
                             for p, s in self.existing.items()]}
        return {'sha': f'new-{path}'}


def test_push_only_changed_files(tmp_path):
    (tmp_path / 'a.csv').write_bytes(b'same\n')
    (tmp_path / 'b.yml').write_bytes(b'changed\n')
    gh = FakeGitHub({'wigos/a.csv': git_blob_sha(b'same\n'),
                     'wigos/b.yml': git_blob_sha(b'old\n')})
    assert gh.push(tmp_path, ('a.csv', 'b.yml'), 'main', 'wigos', 'msg')
    assert gh.calls.count(('POST', 'git/blobs')) == 1
    assert ('PATCH', 'git/refs/heads/main') in gh.calls


def test_no_commit_when_nothing_changed(tmp_path):
    (tmp_path / 'a.csv').write_bytes(b'same\n')
    gh = FakeGitHub({'wigos/a.csv': git_blob_sha(b'same\n')})
    assert gh.push(tmp_path, ('a.csv',), 'main', 'wigos', 'msg') is None
    assert not any(m == 'POST' for m, _ in gh.calls)


def test_obsolete_file_is_deleted(tmp_path):
    (tmp_path / 'a.csv').write_bytes(b'same\n')
    gh = FakeGitHub({'wigos/a.csv': git_blob_sha(b'same\n'),
                     'wigos/old.md': 'x'})
    assert gh.push(tmp_path, ('a.csv',), 'main', 'wigos', 'msg',
                   remove=('wigos/old.md', 'wigos/absent.md'))
    assert ('POST', 'git/trees') in gh.calls


def test_obsolete_paths_move_wigos_to_wsi_mapping():
    from oscar_export.github import obsolete_paths
    old = obsolete_paths('wsi_mapping')
    assert 'wigos/wsi_territory.csv' in old and 'wigos/WIGOS_data_issues.md' in old
    assert not any(p.startswith('wsi_mapping/') and not p.endswith('issues.md')
                   for p in old)
    assert 'wigos/wsi_territory.csv' not in obsolete_paths('wigos')




def test_forgejo_push_one_commit(tmp_path):
    from oscar_export.forgejo import Forgejo
    (tmp_path / 'a.csv').write_bytes(b'new\n')
    (tmp_path / 'b.yml').write_bytes(b'same\n')
    sent = {}

    class F(Forgejo):
        def _call(self, method, path, **kw):
            if path.startswith('git/trees/'):
                return {'tree': [
                    {'path': 'm/a.csv', 'sha': git_blob_sha(b'old\n'), 'type': 'blob'},
                    {'path': 'm/b.yml', 'sha': git_blob_sha(b'same\n'), 'type': 'blob'},
                    {'path': 'wigos/a.csv', 'sha': 'x', 'type': 'blob'}],
                    'truncated': False}
            sent.update(kw['json'])
            return {'commit': {'sha': 'abc'}}

    f = F('owner/repo', 't')
    assert f.push(tmp_path, ('a.csv', 'b.yml'), 'main', 'm', 'msg',
                  remove=('wigos/a.csv',)) == 'abc'
    ops = {(x['operation'], x['path']) for x in sent['files']}
    assert ops == {('update', 'm/a.csv'), ('delete', 'wigos/a.csv')}
    assert sent['branch'] == 'main'
    assert f.api == 'https://codeberg.org/api/v1'
