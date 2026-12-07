const fs = require('fs')
const path = require('path')
const { Readable } = require('stream')

function arg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`)
  if (idx === -1) return fallback
  const value = process.argv[idx + 1]
  return value && !value.startsWith('--') ? value : fallback
}

const SERVER_DIR = __dirname
const DATA_DIR = path.join(SERVER_DIR, 'data')
const DOCS_PATH = path.join(DATA_DIR, 'docs.json')
const UPDATES_DIR = path.join(SERVER_DIR, 'app-updates')
const IMAGES_DIR = path.join(SERVER_DIR, 'botas')
const LOG_PATH = path.join(SERVER_DIR, 'migration-log.json')

const SUPABASE_URL = arg('supabase-url', 'https://hclzsiinpxvyurhqkzei.supabase.co').replace(/\/+$/, '')
const SUPABASE_KEY = arg('supabase-key', process.env.SUPABASE_ANON_KEY || '')
const PUBLIC_URL = arg('public-url', 'http://100.87.226.30:4580').replace(/\/+$/, '')
const UPDATES_SOURCE = arg('updates-source', '')
const BUCKET = arg('bucket', 'botas')

const summary = { docs: 0, images: 0, updateFiles: [], warnings: [] }

function log(message) {
  process.stdout.write(`${message}\n`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function request(url, options, attempts = 3) {
  let lastError
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, options)
      return res
    } catch (e) {
      lastError = e
      await sleep(500 * (i + 1))
    }
  }
  throw lastError
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    ...extra
  }
}

async function downloadToFile(url, dest, headers = {}) {
  const res = await request(url, { headers })
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${url}`)
  if (!res.body) throw new Error(`Sin cuerpo en ${url}`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  await new Promise((resolve, reject) => {
    Readable.fromWeb(res.body)
      .pipe(fs.createWriteStream(dest))
      .on('finish', resolve)
      .on('error', reject)
  })
}

async function migrateDocs() {
  if (!SUPABASE_KEY) {
    summary.warnings.push('Sin clave Supabase: se omite la migración de documentos e imágenes.')
    return
  }
  const all = []
  const limit = 1000
  for (let offset = 0; ; offset += limit) {
    const url = `${SUPABASE_URL}/rest/v1/marquesina_mensajes?select=id,mensaje,activo,orden,created_at&orden=in.(-9998,-9999)&limit=${limit}&offset=${offset}`
    const res = await request(url, { headers: supabaseHeaders() })
    if (!res.ok) {
      summary.warnings.push(`No se pudo leer marquesina_mensajes (HTTP ${res.status}).`)
      return
    }
    const rows = await res.json()
    all.push(...rows)
    if (!Array.isArray(rows) || rows.length < limit) break
  }

  const docs = {}
  for (const row of all) {
    if (!row || !row.id) continue
    docs[row.id] = {
      id: row.id,
      doc_id: row.doc_id || '',
      mensaje: row.mensaje,
      activo: row.activo ? 1 : 0,
      orden: Number(row.orden),
      created_at: row.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString()
    }
  }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(DOCS_PATH, JSON.stringify(docs))
  summary.docs = Object.keys(docs).length
  log(`Documentos migrados: ${summary.docs}`)
}

async function migrateImages() {
  if (!SUPABASE_KEY) return
  const objects = []
  const limit = 1000
  for (let offset = 0; ; offset += limit) {
    const res = await request(`${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: supabaseHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: '', limit, offset })
    })
    if (!res.ok) {
      summary.warnings.push(`No se pudo listar el bucket ${BUCKET} (HTTP ${res.status}).`)
      return
    }
    const rows = await res.json()
    if (!Array.isArray(rows)) break
    objects.push(...rows.filter((r) => r && r.name))
    if (rows.length < limit) break
  }

  for (const item of objects) {
    const name = String(item.name)
    if (item.id === null || name.endsWith('/')) continue
    const encoded = name.split('/').map(encodeURIComponent).join('/')
    const dest = path.join(IMAGES_DIR, ...name.split('/'))
    try {
      await downloadToFile(`${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encoded}`, dest)
      summary.images++
    } catch (e) {
      summary.warnings.push(`Imagen omitida ${name}: ${e.message}`)
    }
  }
  log(`Imágenes migradas: ${summary.images}`)
}

function rewriteLatestYaml(text) {
  const feed = `${PUBLIC_URL}/app-updates/`
  return text
    .replace(/https:\/\/[^/\s]+\.supabase\.co\/storage\/v1\/object\/public\/app-updates\//g, feed)
    .replace(/https:\/\/github\.com\/dealerbotai\/omnicanal-pos\/releases\/download\/v?[^/\s]+\//g, feed)
    .replace(/https:\/\/github\.com\/dealerbotai\/omnicanal-pos\/releases\/latest\/download\//g, feed)
    .replace(/^(url|path): (?!https?:\/\/)(.+)$/gm, `$1: ${feed}$2`)
    .replace(/^(\s*-\s*url): (?!https?:\/\/)(.+)$/gm, `$1: ${feed}$2`)
}

async function copyUpdatesFromSource() {
  if (!fs.existsSync(UPDATES_SOURCE)) {
    summary.warnings.push(`Carpeta de updates no encontrada: ${UPDATES_SOURCE}`)
    return false
  }
  const names = fs.readdirSync(UPDATES_SOURCE).filter((name) => {
    const lower = name.toLowerCase()
    return lower === 'latest.yml' || lower.endsWith('.exe') || lower.endsWith('.blockmap')
  })
  for (const name of names) {
    fs.copyFileSync(path.join(UPDATES_SOURCE, name), path.join(UPDATES_DIR, name))
    summary.updateFiles.push(name)
  }
  const latestPath = path.join(UPDATES_DIR, 'latest.yml')
  if (fs.existsSync(latestPath)) {
    fs.writeFileSync(latestPath, rewriteLatestYaml(fs.readFileSync(latestPath, 'utf8')))
  }
  log(`Updates copiados: ${names.length}`)
  return names.length > 0
}

async function downloadUpdatesFromGithub() {
  try {
    const res = await request('https://api.github.com/repos/dealerbotai/omnicanal-pos/releases/latest', {
      headers: { 'User-Agent': 'omnicanal-selfhost-setup' }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const release = await res.json()
    const assets = (release.assets || []).filter((a) => {
      const lower = a.name.toLowerCase()
      return lower === 'latest.yml' || lower.endsWith('.exe') || lower.endsWith('.blockmap')
    })
    for (const asset of assets) {
      await downloadToFile(asset.browser_download_url, path.join(UPDATES_DIR, asset.name))
      summary.updateFiles.push(asset.name)
    }
    const latestPath = path.join(UPDATES_DIR, 'latest.yml')
    if (fs.existsSync(latestPath)) {
      fs.writeFileSync(latestPath, rewriteLatestYaml(fs.readFileSync(latestPath, 'utf8')))
    }
    log(`Updates descargados desde GitHub: ${assets.length}`)
  } catch (e) {
    summary.warnings.push(`No se pudieron descargar updates desde GitHub: ${e.message}`)
  }
}

async function main() {
  log('Migrando documentos de sincronización...')
  await migrateDocs()
  log('Migrando imágenes del bucket...')
  await migrateImages()
  log('Publicando updates...')
  if (UPDATES_SOURCE) {
    await copyUpdatesFromSource()
  } else {
    await downloadUpdatesFromGithub()
  }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(LOG_PATH, JSON.stringify(summary, null, 2))
  log(`Resultado: ${summary.docs} docs, ${summary.images} imágenes, ${summary.updateFiles.length} archivos de update`)
  for (const warning of summary.warnings) log(`AVISO: ${warning}`)
}

main().catch((e) => {
  log(`ERROR fatal: ${e.stack || e.message}`)
  process.exitCode = 1
})
