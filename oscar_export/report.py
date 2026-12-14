"""wsi_harvest_report.md (Sources and Changes sections) and runs.csv.

gen_wigos_yml.js writes the body of the report (summary and data sections).
This module adds, after its title:

  ## Sources                      one row per harvested source
  ## Changes since the previous run  compared with the previous run's files

and appends one line per run to runs.csv. Only the latest report is kept;
earlier ones are in the git history of the file.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
import csv
import io
from pathlib import Path
import re

REPORT_NAME = 'wsi_harvest_report.md'
RUNS_NAME = 'runs.csv'
RUNS_COLUMNS = ['run_utc', 'sources', 'outputs', 'records', 'deleted', 'complete',
                'wsis_kept', 'wsis_left_out', 'territories', 'nodes',
                'territories_without_node', 'invalid_wsis',
                'wsis_not_matched_own_node', 'wsis_matched_other_node',
                'verification']
MAX_LISTED = 50  # WSIs listed per change type; the rest is counted


@dataclass
class Source:
    id: str                 # short fixed id, e.g. oscar-surface
    name: str
    protocol: str
    endpoint: str
    format: str
    environment: str
    started: datetime
    finished: datetime
    records: int
    deleted: int
    headers_seen: int
    list_size: int | None
    complete: bool
    output: str             # file written from this source


def oscar_source(result) -> Source:
    """Describe an OSCAR/Surface harvest (an ArchiveResult)."""
    s = result.stats
    return Source(
        id='oscar-surface', name='OSCAR/Surface (WMO)',
        protocol='OAI-PMH 2.0, ListRecords', endpoint=result.endpoint,
        format='WMDR 2017 (metadataPrefix=wmdr)', environment=result.env,
        started=result.created, finished=result.finished,
        records=s.records, deleted=s.deleted, headers_seen=s.headers_seen,
        list_size=s.complete_list_size, complete=s.complete,
        output=result.path.name)


@dataclass
class Previous:
    """What the folder held before this run."""
    wsis: dict[str, str]            # WSI -> territory, or issuer
    nodes: dict[str, list[str]]     # node -> patterns
    run: dict[str, str] | None      # last line of runs.csv


def read_csv_territories(path: Path) -> dict[str, str]:
    """WSI -> second column (territory or issuer) of a station file."""
    if not path.exists():
        return {}
    text = path.read_text(encoding='utf-8')
    # Comma-separated; files written before 2026-12-14 used ';'.
    sep = ';' if ';' in text.split('\n', 1)[0] else ','
    rows = list(csv.reader(io.StringIO(text), delimiter=sep))[1:]
    return {r[0]: r[1] for r in rows if len(r) > 1 and r[0]}


def read_yaml_nodes(path: Path) -> dict[str, list[str]]:
    """Node -> patterns, from the YAML written by gen_wigos_yml.js: accept
    patterns, then reject patterns prefixed with '!'. Also reads the format of
    earlier versions (wsi_patterns list)."""
    nodes: dict[str, list[str]] = {}
    if not path.exists():
        return nodes
    current, prefix = None, ''
    for line in path.read_text(encoding='utf-8').splitlines():
        if line and line[0] not in ' #' and line.endswith(':'):
            current, prefix = nodes.setdefault(line[:-1], []), ''
        elif line.strip() in ('accept:', 'reject:'):
            prefix = '!' if line.strip() == 'reject:' else ''
        elif current is not None and line.lstrip().startswith('- '):
            current.append(prefix + line.lstrip()[2:])
    return nodes


def read_runs(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    return list(csv.DictReader(io.StringIO(path.read_text(encoding='utf-8'))))


def read_previous(folder: Path, csv_names: tuple[str, ...], yaml_name: str) -> Previous:
    runs = read_runs(folder / RUNS_NAME)
    wsis: dict[str, str] = {}
    for name in csv_names:
        wsis |= read_csv_territories(folder / name)
    return Previous(wsis,
                    read_yaml_nodes(folder / yaml_name),
                    runs[-1] if runs else None)


def summary_counts(report: str) -> dict[str, str]:
    """Values of the Summary table written by gen_wigos_yml.js."""
    rows = dict(re.findall(r'^\| ([^|]+?) \| ([^|]*?) \|$', report, re.M))
    first = lambda label: (re.match(r'\d+', rows.get(label, '')) or [''])[0]
    return {
        'territories': first('Territories in export'),
        'nodes': first('Nodes written to YAML'),
        'territories_without_node':
            first('Territories without node centre-id (stations not in YAML)'),
        'invalid_wsis': first('Invalid WSIs'),
        'wsis_not_matched_own_node':
            first('Verification: WSIs not matched by their own node'),
        'wsis_matched_other_node':
            first('Verification: WSIs matched by another node'),
    }


def _utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M')


def sources_section(sources: list[Source]) -> str:
    out = ['## Sources', '']
    if not sources:
        out += ['_No harvest information: offline run from files on disk._']
        return '\n'.join(out)
    out += ['| Source | Protocol | Endpoint | Format | Harvest (UTC) | Records '
            '| Deleted | Complete | Output |',
            '|---|---|---|---|---|---|---|---|---|']
    for s in sources:
        env = f' ({s.environment})' if s.environment else ''
        complete = (f'{"yes" if s.complete else "**no**"} '
                    f'({s.headers_seen:,} / {s.list_size:,})'
                    if s.list_size else ('yes' if s.complete else '**no**'))
        out.append(
            f'| {s.name}{env}<br>`{s.id}` | {s.protocol} | `{s.endpoint}` '
            f'| {s.format} | {_utc(s.started)} → {_utc(s.finished)} '
            f'| {s.records:,} | {s.deleted:,} | {complete} | `{s.output}` |')
    return '\n'.join(out)


def _wsi_list(title: str, rows: list[str]) -> list[str]:
    if not rows:
        return []
    out = ['', f'### {title} ({len(rows)})', '']
    out += [f'- {r}' for r in rows[:MAX_LISTED]]
    if len(rows) > MAX_LISTED:
        out.append(f'- … {len(rows) - MAX_LISTED} more')
    return out


def changes_section(prev: Previous, wsis: dict[str, str],
                    nodes: dict[str, list[str]], run: dict[str, str]) -> str:
    out = ['## Changes since the previous run', '']
    if prev.run is None and not prev.wsis:
        out.append('_No previous run in this folder._')
        return '\n'.join(out)

    if prev.run:
        out += [f'Previous run: {prev.run["run_utc"]} UTC '
                f'(`{prev.run["outputs"]}`).', '']
        labels = [('wsis_kept', 'WSIs kept'), ('wsis_left_out', 'WSIs left out'),
                  ('territories', 'Territories'), ('nodes', 'Nodes in the YAML'),
                  ('territories_without_node', 'Territories without node'),
                  ('invalid_wsis', 'Invalid WSIs'),
                  ('wsis_matched_other_node', 'WSIs matched by another node')]
        out += ['| Item | Previous | This run | Change |', '|---|---|---|---|']
        for key, label in labels:
            a, b = prev.run.get(key, ''), run.get(key, '')
            diff = (f'{int(b) - int(a):+d}' if a.isdigit() and b.isdigit()
                    and a != b else '')
            out.append(f'| {label} | {a} | {b} | {diff} |')

    added = sorted(w for w in wsis if w not in prev.wsis)
    removed = sorted(w for w in prev.wsis if w not in wsis)
    moved = sorted(w for w in wsis if w in prev.wsis and prev.wsis[w] != wsis[w])
    new_nodes = sorted(n for n in nodes if n not in prev.nodes)
    gone_nodes = sorted(n for n in prev.nodes if n not in nodes)
    changed_nodes = sorted(n for n in nodes
                           if n in prev.nodes and prev.nodes[n] != nodes[n])

    if not any((added, removed, moved, new_nodes, gone_nodes, changed_nodes)):
        out += ['', 'No WSI, territory, issuer or node change.']
        return '\n'.join(out)
    out += _wsi_list('WSIs added', [f'`{w}` ({wsis[w]})' for w in added])
    out += _wsi_list('WSIs removed', [f'`{w}` ({prev.wsis[w]})' for w in removed])
    out += _wsi_list('Territory or issuer changed',
                     [f'`{w}`: {prev.wsis[w]} → {wsis[w]}' for w in moved])
    out += _wsi_list('Nodes added', [f'`{n}`' for n in new_nodes])
    out += _wsi_list('Nodes removed', [f'`{n}`' for n in gone_nodes])
    out += _wsi_list('Nodes with changed patterns', [f'`{n}`' for n in changed_nodes])
    return '\n'.join(out)


def run_line(sources: list[Source], rows: int, skipped: int, verified: bool,
             report: str, now: datetime) -> dict[str, str]:
    line = {
        'run_utc': _utc(now),
        'sources': '+'.join(s.id for s in sources) or 'offline',
        'outputs': '+'.join(s.output for s in sources),
        'records': str(sum(s.records for s in sources)),
        'deleted': str(sum(s.deleted for s in sources)),
        'complete': 'yes' if sources and all(s.complete for s in sources) else 'no',
        'wsis_kept': str(rows),
        'wsis_left_out': str(skipped),
        'verification': 'passed' if verified else 'failed',
    }
    line.update(summary_counts(report))
    return line


def append_run(folder: Path, line: dict[str, str]) -> None:
    path = folder / RUNS_NAME
    new = not path.exists()
    with path.open('a', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=RUNS_COLUMNS, lineterminator='\n')
        if new:
            w.writeheader()
        w.writerow({k: line.get(k, '') for k in RUNS_COLUMNS})


def finish_report(folder: Path, prev: Previous, sources: list[Source],
                  wsis: dict[str, str], skipped: int, verified: bool,
                  now: datetime | None = None,
                  yaml_name: str = 'wigos_nodes_wsi.yml') -> str:
    """Add Sources and Changes to the report and a line to runs.csv.

    Returns the final report text (also written to the folder).
    """
    now = now or datetime.now(timezone.utc)
    path = folder / REPORT_NAME
    body = path.read_text(encoding='utf-8')
    line = run_line(sources, len(wsis), skipped, verified, body, now)
    nodes = read_yaml_nodes(folder / yaml_name)

    head, sep, rest = body.partition('\n## ')
    intro = ('Report of the latest run only. Earlier reports: git history of '
             f'this file. One line per run: `{RUNS_NAME}`.')
    text = (head.rstrip() + '\n\n' + intro + '\n\n'
            + sources_section(sources) + '\n\n'
            + changes_section(prev, wsis, nodes, line) + '\n\n'
            + (sep.lstrip('\n') + rest if sep else '')).rstrip() + '\n'
    text = re.sub(r'\n{3,}', '\n\n', text)
    part = path.with_name(path.name + '.part')
    part.write_text(text, encoding='utf-8')
    part.replace(path)
    append_run(folder, line)
    return text
