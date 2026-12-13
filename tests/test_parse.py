from pathlib import Path


from oscar_export.harvest import NS, parse_page

FIXTURE = Path(__file__).parent / 'data' / 'mixed_page.xml'


def test_mixed_page_pairs_identifiers_with_own_metadata():
    page = parse_page(FIXTURE.read_bytes())

    assert page.headers_seen == 10
    assert len(page.records) + len(page.deleted) == 10
    assert len(page.deleted) > 0
    assert page.resumption_token
    assert page.complete_list_size

    # each record's own WMDR facility identifier must match its OAI identifier
    for rec in page.records:
        ids = rec.element.xpath(
            './/wmdr:facility/wmdr:ObservingFacility/gml:identifier/text()',
            namespaces={**NS, 'gml': 'http://www.opengis.net/gml/3.2'})
        assert ids, rec.identifier
        assert rec.identifier in [i.strip() for i in ids[0].split(',')], \
            (rec.identifier, ids[0])


def test_oai_error_no_records():
    xml = (b'<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">'
           b'<error code="noRecordsMatch">none</error></OAI-PMH>')
    page = parse_page(xml)
    assert page.records == [] and page.resumption_token is None
