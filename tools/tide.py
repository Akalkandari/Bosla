"""The official tide table of Kuwait's Meteorological Department (Shuwaikh and Shuaiba, five days) as tide.json.

python3 tools/tide.py OUT [SAVED_PAGE]   Times and heights are theirs, unchanged. Anything odd stops it: no table is better than a wrong one.
"""
import json, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

URL = 'https://www.met.gov.kw/Forecasts/marine.php?lang=eng'
PORTS = [('stn1DataArr', 'الشويخ', 29.35, 47.92), ('stn2DataArr', 'الشعيبة', 29.04, 48.16)]
ROW = re.compile(r'new Date\("(\d{4}-\d\d-\d\d \d\d:\d\d)"\),\s*value:\s*(-?[\d.]+),\s*type:\s*"&(u|d)arr;"')
KUWAIT = timezone(timedelta(hours=3))


def parse(page, now):
    ports = []
    for var, name, lat, lng in PORTS:
        block = re.search(r'const %s = \[(.*?)\];' % var, page, re.S)
        v = [[int(datetime.strptime(t, '%Y-%m-%d %H:%M').replace(tzinfo=KUWAIT).timestamp() * 1000), float(h), int(k == 'u')]
             for t, h, k in ROW.findall(block[1] if block else '')]
        if not v: continue   # the site can take one port down for a while
        for a, b in zip(v, v[1:]):
            gap = (b[0] - a[0]) / 36e5
            assert 1 < gap < 13 and a[2] != b[2] and (b[1] > a[1]) == bool(b[2]), (name, a, b)
        assert len(v) >= 6 and all(-1 < x[1] < 6 for x in v) and v[0][0] < now + 864e5 and v[-1][0] > now, name
        ports.append({'name': name, 'lat': lat, 'lng': lng, 'v': v})
    assert ports, 'no table on the page'
    return {'at': int(now), 'source': URL, 'ports': ports}


if __name__ == '__main__':
    if len(sys.argv) > 2: page = open(sys.argv[2], encoding='utf-8').read()
    else: page = urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (compatible; tide-table)'}), timeout=40).read().decode('utf-8', 'replace')
    out = parse(page, time.time() * 1000); json.dump(out, open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False)
    print(', '.join(f"{p['name']} {len(p['v'])}" for p in out['ports']))
