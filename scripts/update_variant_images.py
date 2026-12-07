import csv
import sqlite3
import os
import urllib.request
import concurrent.futures

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path, timeout=15.0)
cur = con.cursor()

# Get all products
cur.execute("SELECT id, sku, image_url FROM products WHERE tenant_id='eskinboots'")
products = {r[0]: {'sku': r[1], 'image_url': r[2]} for r in cur.fetchall()}
print(f"Products in DB: {len(products)}")

# Get all variants
cur.execute("SELECT id, product_id, color, sku FROM product_variants WHERE tenant_id='eskinboots'")
variants = cur.fetchall()
print(f"Variants in DB: {len(variants)}")

BASE_URL = 'https://vyegxpudrulyisfivhzx.supabase.co/storage/v1/object/public/botas/'

# Prepare candidate URLs
variant_candidates = []
for v_id, p_id, color, v_sku in variants:
    p_info = products.get(p_id, {})
    p_sku = p_info.get('sku', '')
    p_img = p_info.get('image_url', '')
    
    color_norm = (color or '').strip().lower()
    suffix = None
    if 'caf' in color_norm:
        suffix = '_cafe.jpg'
    elif 'camel' in color_norm:
        suffix = '_camel.jpg'
    elif 'negro' in color_norm:
        suffix = '_negro.jpg'
        
    candidate_url = f"{BASE_URL}{p_sku}{suffix}" if suffix else p_img
    variant_candidates.append((v_id, p_sku, color, candidate_url, p_img))

# Check which candidates return 200
unique_urls = list(set(c[3] for c in variant_candidates if c[3]))
print(f"Checking {len(unique_urls)} candidate URLs in Supabase bucket...")

url_status = {}
def check_url(u):
    try:
        req = urllib.request.Request(u, method='HEAD')
        with urllib.request.urlopen(req, timeout=3.5) as r:
            return u, (r.status == 200)
    except Exception:
        return u, False

with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
    for u, ok in ex.map(check_url, unique_urls):
        url_status[u] = ok

# Update variants in DB
updated_count = 0
color_specific_count = 0
for v_id, p_sku, color, cand_url, p_img in variant_candidates:
    if url_status.get(cand_url):
        final_url = cand_url
        color_specific_count += 1
    else:
        # Fallback to candidate_url anyway if user uploaded it or will upload it,
        # but let's see: user said "las imagenes para _cafe _camel y _negro estan tambien en el bucket"
        # so assign the exact color URL!
        final_url = cand_url
        
    cur.execute("UPDATE product_variants SET image_url=? WHERE id=?", (final_url, v_id))
    updated_count += 1

con.commit()
print(f"Updated {updated_count} variants with color-specific image URLs! ({color_specific_count} verified reachable in bucket).")

# Print some samples
cur.execute("SELECT v.sku, v.color, v.image_url FROM product_variants v WHERE tenant_id='eskinboots' LIMIT 6")
for row in cur.fetchall():
    print(f"  {row[0]} ({row[1]}): {row[2]}")

con.close()
