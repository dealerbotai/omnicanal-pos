/// <reference path="../pb_data/types.d.ts" />

/**
 * Omnicanal ERP & POS — PocketBase Delta Sync & Bridge Hooks
 * ----------------------------------------------------------
 * Provee endpoints transaccionales de alta velocidad para sincronización
 * fila por fila (delta por secuencia monotónica `seq`) entre instancias
 * idénticas de Electron (`better-sqlite3` local) sobre Tailscale / LAN.
 */

routerAdd('GET', '/api/sync/ping', (e) => {
  const expected = String($os.getenv('OMNICANAL_SYNC_TOKEN') || '').trim()
  if (expected) {
    const info = e.requestInfo()
    const hdr = String(info.headers['x_bridge_token'] || info.headers['x-bridge-token'] || '').trim()
    const auth = String(info.headers['authorization'] || '').trim()
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (hdr !== expected && bearer !== expected) {
      return e.json(401, { ok: false, error: 'Token de acceso inválido en PocketBase.' })
    }
  }

  let totalRecords = 0
  let totalLicenses = 0
  let lastUpdatedAt = null
  try {
    totalRecords = e.app.countRecords('omnicanal_records')
    totalLicenses = e.app.countRecords('omnicanal_licenses')
    const latest = e.app.findRecordsByFilter(
      'omnicanal_licenses',
      "license_key != ''",
      '-updated_at_iso',
      1,
      0
    )
    if (latest && latest.length > 0 && latest[0]) {
      lastUpdatedAt = latest[0].getString('updated_at_iso') || null
    }
  } catch (_) {}

  let host = 'pocketbase-tailscale'
  try {
    const envHost = String($os.getenv('COMPUTERNAME') || $os.getenv('HOSTNAME') || '').trim()
    if (envHost) host = envHost
  } catch (_) {}

  return e.json(200, {
    ok: true,
    mode: 'pocketbase',
    engine: 'PocketBase SQLite WAL',
    hostname: host,
    docsCount: totalRecords,
    licensesCount: totalLicenses,
    lastUpdatedAt: lastUpdatedAt
  })
})

routerAdd('GET', '/api/omnicanal/licenses', (e) => {
  const expected = String($os.getenv('OMNICANAL_SYNC_TOKEN') || '').trim()
  const info = e.requestInfo()
  if (expected) {
    const hdr = String(info.headers['x_bridge_token'] || info.headers['x-bridge-token'] || '').trim()
    const auth = String(info.headers['authorization'] || '').trim()
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (hdr !== expected && bearer !== expected) {
      return e.json(401, { ok: false, error: 'Token de acceso inválido.' })
    }
  }

  const keyFilter = String(info.query['licenseKey'] || '').trim().toUpperCase()
  const slugFilter = String(info.query['slug'] || '').trim().toLowerCase()

  let records = []
  if (keyFilter) {
    records = e.app.findRecordsByFilter(
      'omnicanal_licenses',
      'license_key = {:lk} || slug = {:sl}',
      '-updated_at_iso',
      50,
      0,
      { lk: keyFilter, sl: slugFilter || keyFilter.toLowerCase() }
    )
  } else {
    records = e.app.findRecordsByFilter('omnicanal_licenses', "license_key != ''", '-updated_at_iso', 200, 0)
  }

  const items = []
  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    if (!r) continue
    let tenantObj = null
    const rawJson = r.getString('tenant_json')
    if (rawJson) {
      try {
        tenantObj = JSON.parse(rawJson)
      } catch (_) {}
    }
    items.push({
      licenseKey: r.getString('license_key'),
      canonicalTenantId: r.getString('canonical_tenant_id'),
      slug: r.getString('slug'),
      lastSeq: r.getInt('last_seq'),
      updatedAt: r.getString('updated_at_iso'),
      tenant: tenantObj
    })
  }

  return e.json(200, { ok: true, items: items })
})

routerAdd('GET', '/api/omnicanal/delta', (e) => {
  const expected = String($os.getenv('OMNICANAL_SYNC_TOKEN') || '').trim()
  const info = e.requestInfo()
  if (expected) {
    const hdr = String(info.headers['x_bridge_token'] || info.headers['x-bridge-token'] || '').trim()
    const auth = String(info.headers['authorization'] || '').trim()
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (hdr !== expected && bearer !== expected) {
      return e.json(401, { ok: false, error: 'Token de acceso inválido.' })
    }
  }

  const licenseKey = String(info.query['licenseKey'] || '').trim().toUpperCase()
  if (!licenseKey) {
    return e.json(400, { ok: false, error: 'licenseKey es requerido.' })
  }

  const afterSeq = Math.max(0, parseInt(String(info.query['afterSeq'] || '0'), 10) || 0)
  const rawLimit = parseInt(String(info.query['limit'] || '500'), 10) || 500
  const limit = Math.min(Math.max(rawLimit, 1), 1000)

  let licMeta = null
  let remoteLastSeq = 0
  try {
    const licRec = e.app.findFirstRecordByData('omnicanal_licenses', 'license_key', licenseKey)
    if (licRec) {
      remoteLastSeq = licRec.getInt('last_seq')
      let tenantObj = null
      const rawTenant = licRec.getString('tenant_json')
      if (rawTenant) {
        try {
          tenantObj = JSON.parse(rawTenant)
        } catch (_) {}
      }
      licMeta = {
        licenseKey: licRec.getString('license_key'),
        canonicalTenantId: licRec.getString('canonical_tenant_id'),
        slug: licRec.getString('slug'),
        lastSeq: remoteLastSeq,
        updatedAt: licRec.getString('updated_at_iso'),
        tenant: tenantObj
      }
    }
  } catch (_) {}

  const rows = e.app.findRecordsByFilter(
    'omnicanal_records',
    'license_key = {:lk} && seq > {:seq}',
    '+seq',
    limit + 1,
    0,
    { lk: licenseKey, seq: afterSeq }
  )

  const hasMore = rows.length > limit
  const slice = hasMore ? rows.slice(0, limit) : rows
  const items = []
  let maxSeqInBatch = afterSeq

  for (let i = 0; i < slice.length; i++) {
    const r = slice[i]
    if (!r) continue
    const s = r.getInt('seq')
    if (s > maxSeqInBatch) maxSeqInBatch = s
    const isDel = r.getBool('is_deleted')
    let rowObj = null
    if (!isDel) {
      const rj = r.getString('row_json')
      if (rj) {
        try {
          rowObj = JSON.parse(rj)
        } catch (_) {}
      }
    }
    items.push({
      tableName: r.getString('table_name'),
      recordId: r.getString('record_id'),
      isDeleted: isDel,
      seq: s,
      updatedAt: r.getString('updated_at_iso'),
      row: rowObj
    })
  }

  return e.json(200, {
    ok: true,
    licenseMeta: licMeta,
    remoteLastSeq: remoteLastSeq,
    nextSeq: maxSeqInBatch,
    hasMore: hasMore,
    items: items
  })
})

routerAdd('POST', '/api/omnicanal/batch-push', (e) => {
  const expected = String($os.getenv('OMNICANAL_SYNC_TOKEN') || '').trim()
  const info = e.requestInfo()
  if (expected) {
    const hdr = String(info.headers['x_bridge_token'] || info.headers['x-bridge-token'] || '').trim()
    const auth = String(info.headers['authorization'] || '').trim()
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (hdr !== expected && bearer !== expected) {
      return e.json(401, { ok: false, error: 'Token de acceso inválido.' })
    }
  }

  const body = info.body || {}
  const licenseKey = String(body.licenseKey || '').trim().toUpperCase()
  if (!licenseKey) {
    return e.json(400, { ok: false, error: 'licenseKey es requerido.' })
  }

  const items = Array.isArray(body.items) ? body.items : []
  const tenantMeta = body.tenant || null
  const canonicalTenantId = String(body.canonicalTenantId || (tenantMeta && tenantMeta.id) || '').trim()
  const slug = String((tenantMeta && tenantMeta.slug) || '').trim().toLowerCase()
  const nowIso = new Date().toISOString()

  let finalSeq = 0
  let savedCount = 0

  e.app.runInTransaction((txApp) => {
    const licCol = txApp.findCollectionByNameOrId('omnicanal_licenses')
    const recCol = txApp.findCollectionByNameOrId('omnicanal_records')

    let licRec = null
    try {
      licRec = txApp.findFirstRecordByData('omnicanal_licenses', 'license_key', licenseKey)
    } catch (_) {
      licRec = null
    }

    if (!licRec) {
      licRec = new Record(licCol)
      licRec.set('license_key', licenseKey)
      licRec.set('last_seq', 0)
    }

    let currentSeq = licRec.getInt('last_seq') || 0

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (!item) continue
      const tableName = String(item.tableName || '').trim()
      const recordId = String(item.recordId || '').trim()
      if (!tableName || !recordId) continue

      const syncKey = licenseKey + '::' + tableName + '::' + recordId
      const isDeleted = Boolean(item.isDeleted)
      const stableJson = (val) => {
        if (val === null || val === undefined || typeof val !== 'object') {
          return JSON.stringify(val)
        }
        if (Array.isArray(val)) {
          const arr = []
          for (let k = 0; k < val.length; k++) arr.push(stableJson(val[k]))
          return '[' + arr.join(',') + ']'
        }
        const keys = Object.keys(val).sort()
        const pairs = []
        for (let k = 0; k < keys.length; k++) {
          const key = keys[k]
          if (val[key] === undefined) continue
          pairs.push(JSON.stringify(key) + ':' + stableJson(val[key]))
        }
        return '{' + pairs.join(',') + '}'
      }
      const rowJson = isDeleted ? '' : stableJson(item.row || {})

      let existing = null
      try {
        existing = txApp.findFirstRecordByData('omnicanal_records', 'sync_key', syncKey)
      } catch (_) {
        existing = null
      }

      // Si el contenido exacto ya es idéntico en servidor, evitar incrementar seq innecesariamente
      if (
        existing &&
        existing.getBool('is_deleted') === isDeleted &&
        (isDeleted || existing.getString('row_json') === rowJson)
      ) {
        continue
      }

      currentSeq += 1
      const targetRec = existing || new Record(recCol)
      targetRec.set('sync_key', syncKey)
      targetRec.set('license_key', licenseKey)
      targetRec.set('table_name', tableName)
      targetRec.set('record_id', recordId)
      targetRec.set('row_json', rowJson)
      targetRec.set('is_deleted', isDeleted)
      targetRec.set('seq', currentSeq)
      targetRec.set('updated_at_iso', String(item.updatedAt || nowIso))
      txApp.save(targetRec)
      savedCount += 1
    }

    if (canonicalTenantId) licRec.set('canonical_tenant_id', canonicalTenantId)
    if (slug) licRec.set('slug', slug)
    if (tenantMeta) licRec.set('tenant_json', JSON.stringify(tenantMeta))
    if (savedCount > 0 || tenantMeta || !licRec.getString('updated_at_iso')) {
      licRec.set('last_seq', currentSeq)
      licRec.set('updated_at_iso', nowIso)
      txApp.save(licRec)
    }
    finalSeq = currentSeq
  })

  return e.json(200, {
    ok: true,
    licenseKey: licenseKey,
    savedCount: savedCount,
    lastSeq: finalSeq
  })
})

routerAdd('POST', '/api/omnicanal/reset-license', (e) => {
  const expected = String($os.getenv('OMNICANAL_SYNC_TOKEN') || '').trim()
  const info = e.requestInfo()
  if (expected) {
    const hdr = String(info.headers['x_bridge_token'] || info.headers['x-bridge-token'] || '').trim()
    const auth = String(info.headers['authorization'] || '').trim()
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (hdr !== expected && bearer !== expected) {
      return e.json(401, { ok: false, error: 'Token de acceso inválido.' })
    }
  }

  const body = info.body || {}
  const licenseKey = String(body.licenseKey || '').trim().toUpperCase()
  if (!licenseKey) {
    return e.json(400, { ok: false, error: 'licenseKey es requerido.' })
  }

  const deleteLicenseMeta = Boolean(body.deleteLicenseMeta)
  let deletedCount = 0

  e.app.runInTransaction((txApp) => {
    while (true) {
      const batch = txApp.findRecordsByFilter(
        'omnicanal_records',
        'license_key = {:lk}',
        '',
        500,
        0,
        { lk: licenseKey }
      )
      if (!batch || batch.length === 0) break
      for (let i = 0; i < batch.length; i++) {
        if (batch[i]) {
          txApp.delete(batch[i])
          deletedCount += 1
        }
      }
    }

    try {
      const licRec = txApp.findFirstRecordByData('omnicanal_licenses', 'license_key', licenseKey)
      if (licRec) {
        if (deleteLicenseMeta) {
          txApp.delete(licRec)
        } else {
          licRec.set('last_seq', 0)
          licRec.set('updated_at_iso', new Date().toISOString())
          txApp.save(licRec)
        }
      }
    } catch (_) {}
  })

  return e.json(200, { ok: true, deletedCount: deletedCount })
})
