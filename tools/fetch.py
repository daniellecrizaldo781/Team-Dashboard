#!/usr/bin/env python3
"""
Downloads the two source Google Sheets as .xlsx, then the rest of the pipeline
(togrid.py -> mkmock.js -> bake.js) runs unchanged.

No Google account, service account, key or token is involved. Google's own
export endpoint serves any sheet whose link sharing is "Anyone with the link",
which is how the Call EOD and Sales dashboards already work.

Sheet IDs come from the environment so they stay out of the committed files:
  PERF_SHEET_ID   - Team QA sheet id
  SCHED_SHEET_ID  - Leave / Schedule sheet id
  CASC_SHEET_ID   - Cascades & Handling sheet id (repo secret, link-shared)
  PRODUCT_SHEET_ID - Products sheet id (repo secret, link-shared)
  COE_SHEET_ID    - COE Request sheet id (repo secret, link-shared)
  CALC_SHEET_ID   - Price list / change-calculator sheet id (link-shared)

Run locally:
  PERF_SHEET_ID=... SCHED_SHEET_ID=... CASC_SHEET_ID=... python tools/fetch.py
"""
import os
import sys
import http.client
import urllib.error
import urllib.request

EXPORT = 'https://docs.google.com/spreadsheets/d/{id}/export?format=xlsx'
TIMEOUT = 180

# Price list for the Change / Upsell / Return calculators. A sheet id is not a
# credential - this sheet is link-shared read-only - so it ships as a default and
# CI keeps working even before CALC_SHEET_ID is added to the repo secrets.
CALC_SHEET_ID_DEFAULT = '1fVeWPLmbsV7t9MTUbBBmqWlAyYwfO0We9UT-TL7eEpg'


def die(msg):
    sys.stderr.write('fetch.py: ' + msg + '\n')
    sys.exit(1)


def get(sheet_id, out):
    req = urllib.request.Request(
        EXPORT.format(id=sheet_id),
        # without a normal UA Google sometimes serves an interstitial page
        headers={'User-Agent': 'Mozilla/5.0 (compatible; dashboard-refresh)'})

    # Google's export endpoint is occasionally flaky (connection drops mid-stream,
    # e.g. http.client.IncompleteRead). Retry a few times with backoff before giving
    # up, so a transient blip doesn't fail the whole hourly refresh.
    import time
    last_err = None
    for attempt in range(1, 5):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                body = r.read()
            break
        except http.client.IncompleteRead as e:
            last_err = 'IncompleteRead (%d bytes)' % (e.partial and len(e.partial) or 0)
        except urllib.error.URLError as e:
            last_err = 'network error: %s' % e.reason
        except http.client.HTTPException as e:
            last_err = 'HTTP error: %s' % e
        if attempt < 4:
            print('  retry %d/4 for %s (%s)' % (attempt, out, last_err))
            time.sleep(2 * attempt)
    else:
        die('download of %s failed after 4 attempts: %s' % (out, last_err))

    # A sharing/consent page returns 200 with HTML, so check the real format.
    # Every .xlsx is a zip and starts with the bytes 'PK'.
    if not body.startswith(b'PK'):
        die('%s did not come back as a spreadsheet (got %d bytes starting %r).\n'
            '  That usually means the sheet is not link-shared. Open it ->\n'
            '  Share -> General access -> "Anyone with the link" -> Viewer.'
            % (out, len(body), body[:40]))

    with open(out, 'wb') as fh:
        fh.write(body)
    print('  %-11s %8.0f KB' % (out, len(body) / 1024))


def main():
    perf = os.environ.get('PERF_SHEET_ID', '').strip()
    sched = os.environ.get('SCHED_SHEET_ID', '').strip()
    casc = os.environ.get('CASC_SHEET_ID', '').strip()
    prod = os.environ.get('PRODUCT_SHEET_ID', '').strip()
    coe = os.environ.get('COE_SHEET_ID', '').strip()
    calc = os.environ.get('CALC_SHEET_ID', '').strip() or CALC_SHEET_ID_DEFAULT
    missing = [n for n, v in (('PERF_SHEET_ID', perf), ('SCHED_SHEET_ID', sched), ('PRODUCT_SHEET_ID', prod)) if not v]
    if missing:
        die('missing environment variable(s): ' + ', '.join(missing))

    print('downloading sheets (no credentials needed)')
    get(perf, 'qa.xlsx')
    get(sched, 'sched.xlsx')
    if casc:
        get(casc, 'casc.xlsx')
    get(prod, 'prod.xlsx')
    if coe:
        get(coe, 'coe.xlsx')
    get(calc, 'calc.xlsx')


if __name__ == '__main__':
    main()
