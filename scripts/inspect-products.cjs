const { app } = require('electron')
const path = require('path')
const Database = require('better-sqlite3')

app.whenReady().then(() => {
  const dbPath = path.join(app.getPath('userData'), 'pos.db')
  console.log('dbPath:', dbPath)
  const db = new Database(dbPath)

  const tenants = db.prepare('SELECT id, slug, name FROM tenants').all()
  console.log('Tenants:', tenants)

  for (const t of tenants) {
    const count = db.prepare('SELECT count(*) as c FROM products WHERE tenant_id = ?').get(t.id).c
    console.log(`Tenant ${t.name} (${t.id}) has ${count} products`)
    if (count > 0) {
      const sample = db.prepare('SELECT id, sku, name, model_code, style_code, image_url FROM products WHERE tenant_id = ? LIMIT 10').all(t.id)
      console.log('Sample products:', sample)
    }
  }

  app.exit(0)
})
