const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')

const SERVER_DIR = __dirname
const CONFIG_PATH = path.join(SERVER_DIR, 'config.json')
const DATA_DIR = path.join(SERVER_DIR, 'data')
const DOCS_PATH = path.join(DATA_DIR, 'docs.json')
const UPDATES_DIR = path.join(SERVER_DIR, 'app-updates')
const IMAGES_DIR = path.join(SERVER_DIR, 'botas')
const LOG_PATH = path.join(SERVER_DIR, 'server.log')

const defaults = { port: 4580, token: '', publicUrl: '' }
let config = { ...defaults }
try {
  const rawConfig = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '')
  config = { ...defaults, ...JSON.parse(rawConfig) }
} catch (e) {
  config = { ...defaults }
}

const PORT = Number(config.port) || 4580
const TOKEN = String(config.token || '').trim()
const MAX_BODY_BYTES = 50 * 1024 * 1024

for (const dir of [DATA_DIR, UPDATES_DIR, IMAGES_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

let docs = {}
try {
  const rawDocs = fs.readFileSync(DOCS_PATH, 'utf8').replace(/^\uFEFF/, '')
  const parsed = JSON.parse(rawDocs)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) docs = parsed
} catch (e) {
  docs = {}
}

let persistTimer = null

function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`
  process.stdout.write(line)
  try {
    fs.appendFileSync(LOG_PATH, line)
  } catch (e) {}
}

function persistNow() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  const temp = `${DOCS_PATH}.tmp`
  fs.writeFileSync(temp, JSON.stringify(docs))
  fs.renameSync(temp, DOCS_PATH)
}

function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    try {
      persistNow()
    } catch (e) {
      log(`ERROR al guardar docs.json: ${e.message}`)
    }
  }, 200)
}

function docIdToUuid(docId) {
  const crypto = require('crypto')
  const hash = crypto.createHash('sha1').update(`omnicanal-v1:${docId}`).digest('hex')
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32)
  ].join('-')
}

function docIdFromMensaje(mensaje, fallbackId) {
  try {
    const parsed = JSON.parse(mensaje)
    if (parsed && parsed.__omnicanal_id) return String(parsed.__omnicanal_id)
  } catch (e) {}
  return String(fallbackId || '')
}

function nowUtc() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19)
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,apikey,Authorization,Prefer,x-bridge-token'
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders
  })
  res.end(JSON.stringify(data))
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8', ...corsHeaders })
  res.end(text)
}

function authorized(req) {
  if (!TOKEN) return true
  const bridgeToken = String(req.headers['x-bridge-token'] || '').trim()
  if (bridgeToken === TOKEN) return true
  const auth = String(req.headers.authorization || '').trim()
  if (auth.startsWith('Bearer ') && auth.slice(7).trim() === TOKEN) return true
  return false
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload demasiado grande'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

const MIME = {
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.blockmap': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
}

function serveStatic(req, res, rootDir, relativePath) {
  let decoded
  try {
    decoded = decodeURIComponent(relativePath)
  } catch (e) {
    sendText(res, 400, 'Bad Request')
    return
  }
  const clean = decoded.replace(/\\/g, '/').replace(/^\/+/, '')
  const filePath = path.resolve(rootDir, clean)
  if (!filePath.startsWith(path.resolve(rootDir) + path.sep)) {
    sendText(res, 403, 'Forbidden')
    return
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendText(res, 404, 'Not found')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': fs.statSync(filePath).size,
    'Cache-Control': 'no-cache',
    ...corsHeaders
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).pipe(res)
}

function handleDocsApi(req, res, url) {
  if (req.method === 'GET') {
    const eq = url.searchParams.get('id')
    const orden = url.searchParams.get('orden')
    let rows = Object.values(docs)
    if (eq) {
      const wanted = eq.startsWith('eq.') ? eq.slice(3) : eq
      rows = rows.filter((r) => r.id === wanted)
    }
    if (orden) {
      const match = orden.match(/^in\.\(([^)]+)\)$/)
      if (match) {
        const nums = match[1].split(',').map((n) => Number(n.trim())).filter(Number.isFinite)
        rows = rows.filter((r) => nums.includes(Number(r.orden)))
      }
    }
    sendJson(res, 200, rows.map((r) => ({
      id: r.id,
      mensaje: r.mensaje,
      activo: Boolean(r.activo),
      orden: Number(r.orden),
      created_at: r.created_at
    })))
    return
  }

  if (req.method === 'POST') {
    readBody(req).then((body) => {
      let items
      try {
        const parsed = JSON.parse(body)
        items = Array.isArray(parsed) ? parsed : [parsed]
      } catch (e) {
        sendJson(res, 400, { ok: false, error: 'JSON inválido' })
        return
      }
      let count = 0
      for (const item of items) {
        if (!item || typeof item.mensaje !== 'string') continue
        const docId = docIdFromMensaje(item.mensaje, item.id)
        const uuid = String(item.id || docIdToUuid(docId))
        const previous = docs[uuid]
        docs[uuid] = {
          id: uuid,
          doc_id: docId,
          mensaje: item.mensaje,
          activo: item.activo ? 1 : 0,
          orden: Number.isFinite(Number(item.orden)) ? Number(item.orden) : -9999,
          created_at: previous ? previous.created_at : (item.created_at || nowUtc()),
          updated_at: nowUtc()
        }
        count++
      }
      schedulePersist()
      sendJson(res, 201, { ok: true, count })
    }).catch((e) => sendJson(res, 500, { ok: false, error: e.message }))
    return
  }

  if (req.method === 'DELETE') {
    const eq = url.searchParams.get('id')
    const wanted = eq ? (eq.startsWith('eq.') ? eq.slice(3) : eq) : ''
    if (wanted && docs[wanted]) {
      delete docs[wanted]
      schedulePersist()
    }
    sendJson(res, 200, { ok: true })
    return
  }

  sendJson(res, 405, { ok: false, error: 'Método no permitido' })
}

const server = http.createServer((req, res) => {
  let url
  try {
    url = new URL(req.url, 'http://localhost')
  } catch (e) {
    sendJson(res, 400, { ok: false, error: 'URL inválida' })
    return
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders)
    res.end()
    return
  }

  const pathname = url.pathname

  if (pathname.startsWith('/app-updates/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed')
      return
    }
    serveStatic(req, res, UPDATES_DIR, pathname.slice('/app-updates/'.length))
    return
  }

  if (pathname.startsWith('/botas/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'Method not allowed')
      return
    }
    serveStatic(req, res, IMAGES_DIR, pathname.slice('/botas/'.length))
    return
  }

  if (!authorized(req)) {
    sendJson(res, 401, { ok: false, error: 'Token del Servidor Propio no válido' })
    return
  }

  if (pathname === '/api/sync/ping' || pathname === '/rest/v1/projects' || pathname === '/') {
    sendJson(res, 200, {
      ok: true,
      mode: 'own_server',
      hostname: os.hostname(),
      port: PORT,
      publicUrl: config.publicUrl || '',
      docsCount: Object.keys(docs).length,
      lastUpdatedAt: docs ? Object.values(docs).map((d) => d.updated_at).filter(Boolean).sort().pop() || null : null
    })
    return
  }

  if (pathname === '/rest/v1/marquesina_mensajes') {
    handleDocsApi(req, res, url)
    return
  }

  sendJson(res, 404, { ok: false, error: `Ruta no encontrada en Servidor Propio: ${pathname}` })
})

server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
})

function shutdown() {
  try {
    persistNow()
  } catch (e) {}
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

server.listen(PORT, '0.0.0.0', () => {
  log(`Servidor Propio Omnicanal escuchando en 0.0.0.0:${PORT}`)
  log(`Docs cargados: ${Object.keys(docs).length}`)
  log(`Token: ${TOKEN ? 'activo' : 'desactivado (red privada)'}`)
  log(`Updates: ${UPDATES_DIR}`)
  log(`Imágenes: ${IMAGES_DIR}`)
})
