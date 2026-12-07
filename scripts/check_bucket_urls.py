import csv
import urllib.request
import concurrent.futures

with open('google_merchant_feed.csv', 'r', encoding='utf-8') as f:
    rows = list(csv.DictReader(f))

urls_to_test = {}
for r in rows:
    sku = r['id']
    img = r['image_link'].strip()
    if img:
        urls_to_test[img] = (sku, 'main')
    add = [a.strip() for a in r['additional_image_link'].split(',') if a.strip()]
    for a in add:
        if '_cafe' in a:
            urls_to_test[a] = (sku, 'cafe')
        elif '_camel' in a:
            urls_to_test[a] = (sku, 'camel')
        elif '_negro' in a:
            urls_to_test[a] = (sku, 'negro')

print(f"Total unique URLs to test: {len(urls_to_test)}")

results = {}
def check_url(url):
    try:
        req = urllib.request.Request(url, method='HEAD')
        with urllib.request.urlopen(req, timeout=4) as resp:
            return url, resp.status == 200
    except Exception:
        return url, False

with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
    futures = [executor.submit(check_url, u) for u in urls_to_test.keys()]
    for f in concurrent.futures.as_completed(futures):
        u, ok = f.result()
        results[u] = ok

ok_count = sum(1 for v in results.values() if v)
print(f"OK URLs: {ok_count} / {len(results)}")

# Breakdown by type
by_type = {'main': [0, 0], 'cafe': [0, 0], 'camel': [0, 0], 'negro': [0, 0]}
for u, ok in results.items():
    sku, t = urls_to_test[u]
    by_type[t][1] += 1
    if ok:
        by_type[t][0] += 1

for t, (ok, total) in by_type.items():
    print(f"Type {t}: {ok} / {total} found")
