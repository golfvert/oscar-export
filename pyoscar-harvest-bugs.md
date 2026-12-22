# pyoscar: `OSCARClient.harvest_records()` bugs

**Affects:** `pyoscar/__init__.py`, `OSCARClient.harvest_records()` (and therefore `pyoscar harvest`)
**Checked against:** `main` @ `ea120724f32daed9b4a9283ce126ab2ab8062b31` (2026-03-12), live `https://oscar.wmo.int/oai/provider` on 2026-12-11

**Status (2026-12-22):** pyoscar 0.10.0 fixes items 1 and 2 and the `from=` parameter (section 3) ([#18](https://github.com/wmo-cop/pyoscar/pull/18)). The missing timeout and retry, the undetected OAI `<error>` responses and the DEBUG logging are still open: [wmo-cop/pyoscar#20](https://github.com/wmo-cop/pyoscar/issues/20).

The two main problems:

1. **Records are saved under the wrong WIGOS identifier.** Deleted records shift the identifier/record pairing.
2. **The harvest never ends.** After the last page, harvesting restarts from the beginning.

Both happen with no error message.

---

## 1. Records paired with the wrong identifier

### What happens

```python
# __init__.py ~L388-393
records = f'{{{oai_ns}}}ListRecords/{{{oai_ns}}}record/{{{oai_ns}}}metadata/{{{wmdr_ns}}}WIGOSMetadataRecord'
identifiers = f'{{{oai_ns}}}ListRecords/{{{oai_ns}}}record/{{{oai_ns}}}header/{{{oai_ns}}}identifier'

yield zip([i.text for i in xml.findall(identifiers)],
          xml.findall(records))
```

The code collects all identifiers on the page into one list and all WMDR records into another, then pairs them **by position**.

OSCAR's OAI feed includes **deleted records**: `<header status="deleted">` with no `<metadata>`. Each deleted record makes the identifier list one longer than the record list, so every pair after it is shifted:

```
Page contents          zip() pairs
-------------          -----------
A  + metadata A        A -> metadata A   ok
B  (deleted)           B -> metadata C   WRONG
C  + metadata C        C -> metadata D   WRONG
D  + metadata D        D -> (dropped)
```

With `pyoscar harvest`, station C's record is written to `B.xml`, and so on.

### How often

In a full harvest on 2026-12-11, `completeListSize` was 62,753. Of those, 322 were deleted, and all of them were at the start of the list:

| Page (live OSCAR) | Records | Deleted |
|-------------------|---------|---------|
| 1                 | 300     | 300     |
| 2                 | 300     | 22      |
| 3–210             | 300     | 0       |

So page 1 yields nothing, and on page 2 run through `harvest_records()` unchanged: **278 pairs yielded, 278 with the wrong record**. Every page that contains a deleted record is affected, and the number of such pages changes as stations are deleted in OSCAR. To check, compare each yielded identifier with the `gml:identifier` of the `ObservingFacility` inside the record it was paired with.

### Suggested fix

Iterate per `<record>` so each header stays with its own metadata, and skip deleted ones:

```python
for rec in xml.findall(f'{{{oai_ns}}}ListRecords/{{{oai_ns}}}record'):
    header = rec.find(f'{{{oai_ns}}}header')
    if header.get('status') == 'deleted':
        continue
    identifier = header.findtext(f'{{{oai_ns}}}identifier')
    wmdr = rec.find(f'{{{oai_ns}}}metadata/{{{wmdr_ns}}}WIGOSMetadataRecord')
    if wmdr is not None:
        yield identifier, wmdr
```

This yields `(identifier, element)` tuples directly instead of one `zip` per page. That changes the API, so the CLI loop needs updating to match. Alternatively, keep one list of pairs per page.

---

## 2. Harvest never terminates

### What happens

```python
# __init__.py ~L379-387
rt = xml.find(element)

if rt is not None:
    resumption_token = rt.text
else:
    stop_harvest = True
```

Under OAI-PMH, the **last** page still has a `<resumptionToken>` element, but it is **empty**. OSCAR does this too:

```xml
<resumptionToken completeListSize="62753" cursor="62753"/>
```

On the last page, `rt is not None`, so `stop_harvest` stays `False` and `resumption_token` is set to `None` (an empty element's `.text`). The next loop iteration sees no token and sends the **initial** request (`metadataPrefix=wmdr`). The harvest starts again from page 1 and repeats forever.

### Reproduction (mocked server)

The script below serves one page that has a token, then a final page with an empty token. The requests pyoscar sends are:

```
verb=ListRecords&metadataPrefix=wmdr
verb=ListRecords&resumptionToken=300/600/62753/wmdr/null/null/null
verb=ListRecords&metadataPrefix=wmdr          <- restarted
verb=ListRecords&resumptionToken=300/600/62753/wmdr/null/null/null
verb=ListRecords&metadataPrefix=wmdr          <- restarted
...
```

### Suggested fix

```python
if rt is not None and rt.text and rt.text.strip():
    resumption_token = rt.text.strip()
else:
    stop_harvest = True
```

---

## 3. Smaller issues in the same method

- **`date_from` is sent without a parameter name** (~L370):
  ```python
  request = f"{request}&{date_from.strftime('%Y-%m-%d')}"
  ```
  This produces `...&2024-01-01` instead of `...&from=2024-01-01`, so the server ignores incremental harvesting. The fix is `&from={...}`.
- **No timeout and no retry** (~L372): `requests.get(request, headers=self.headers)` ignores `self.timeout`. One network hiccup in a ~210-page harvest, with pages of about 20 MB each, kills the whole run, and a stalled connection can hang it indefinitely. At minimum pass `timeout=self.timeout`. Retrying the failed page with backoff would be better.
- **OAI `<error>` responses are not detected**, for example `badResumptionToken` or `noRecordsMatch`. A page like that has no records and no token, so the harvest stops early as if it had finished successfully.
- The raw page is logged at DEBUG (`LOGGER.debug(f'Raw XML response:\n{response.text}')`). That is ~20 MB per page, so `--verbosity DEBUG` floods the logs.

---

## Reproduction script

You need pyoscar installed and a saved OSCAR `ListRecords` page that contains at least one deleted record and has a non-empty resumption token. Usage: `python repro.py page.xml`

```python
import sys, itertools
from unittest import mock
import pyoscar

first = open(sys.argv[1], 'rb').read()   # real mixed page, with resumptionToken
last = b'''<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><ListRecords>
<record><header><identifier>X</identifier></header></record>
<resumptionToken completeListSize="2" cursor="2"/></ListRecords></OAI-PMH>'''

urls = []
def fake_get(url, headers=None):
    urls.append(url)
    r = mock.Mock(); r.url = url; r.status_code = 200
    r.content = last if 'resumptionToken' in url else first
    r.text = r.content.decode()
    return r

# Bug 2: never terminates
with mock.patch.object(pyoscar.requests, 'get', fake_get):
    for _ in itertools.islice(pyoscar.OSCARClient().harvest_records(), 6):
        pass
for u in urls:
    print(u.split('?')[1])

# Bug 1: wrong pairing
with mock.patch.object(pyoscar.requests, 'get', fake_get):
    batch = next(pyoscar.OSCARClient().harvest_records())
    bad = total = 0
    for ident, rec in batch:
        total += 1
        gid = rec.xpath('.//*[local-name()="ObservingFacility"]'
                        '/*[local-name()="identifier"]/text()')[0]
        if ident not in [s.strip() for s in gid.split(',')]:
            bad += 1
    print(f'{total} pairs yielded, {bad} with the wrong record')
```

To get a suitable page:
```
curl -o page.xml 'https://oscar.wmo.int/oai/provider?verb=ListRecords&resumptionToken=300/600/62753/wmdr/null/null/null'
```
(Adjust the token to the current `completeListSize`, or follow the token from the first `metadataPrefix=wmdr` page.)
