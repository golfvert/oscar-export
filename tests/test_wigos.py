from pathlib import Path

from lxml import etree

from oscar_export.harvest import parse_page
from oscar_export.wigos import keep, territory_code

FIXTURE = Path(__file__).parent / 'data' / 'mixed_page.xml'

RECORD = '''<wmdr:WIGOSMetadataRecord xmlns:wmdr="http://def.wmo.int/wmdr/2017"
  xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:xlink="http://www.w3.org/1999/xlink">
 <wmdr:territory><wmdr:Territory>
  <wmdr:territoryName xlink:href="http://codes.wmo.int/wmdr/TerritoryName/{old}"/>
  <wmdr:validPeriod><gml:TimePeriod><gml:beginPosition>2001-01-01</gml:beginPosition>
   <gml:endPosition>2020-01-01</gml:endPosition></gml:TimePeriod></wmdr:validPeriod>
 </wmdr:Territory></wmdr:territory>
 <wmdr:territory><wmdr:Territory>
  <wmdr:territoryName xlink:href="http://codes.wmo.int/wmdr/TerritoryName/{new}"/>
  <wmdr:validPeriod><gml:TimePeriod><gml:beginPosition>1990-01-01</gml:beginPosition>
   <gml:endPosition/></gml:TimePeriod></wmdr:validPeriod>
 </wmdr:Territory></wmdr:territory>
</wmdr:WIGOSMetadataRecord>'''


def test_current_territory_wins():
    el = etree.fromstring(RECORD.format(old='SCG', new='SRB'))
    assert territory_code(el) == 'SRB'


def test_every_harvested_record_has_a_territory():
    page = parse_page(FIXTURE.read_bytes())
    codes = [territory_code(r.element) for r in page.records]
    assert codes and all(codes)


def test_keep():
    assert keep('0-20000-0-40904', 'AFG')
    assert not keep('0-22000-0-ABC', 'USA')
    assert not keep('0-22001-0-ABC', 'USA')
    assert not keep('NaN-NaN-NaN-undefined', 'ZAF')
    assert not keep('0-20000-0-1', 'inapplicable')
    assert not keep('0-20000-0-1', None)
