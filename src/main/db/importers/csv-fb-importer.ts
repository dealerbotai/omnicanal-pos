import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { app } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { upsertProduct } from '../repositories/products.repo'
import { setInventory } from '../repositories/inventory.repo'
import { variantSku } from '../repositories/variants.repo'
import { ean13FromSku } from '../../../shared/lib/barcode'

function parsePrice(s: string | null | undefined): number {
  if (!s) return 0
  const cleaned = s.replace(/[^0-9.,]/g, '').replace(',', '.')
  const n = parseFloat(cleaned)
  return isNaN(n) ? 0 : n
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
}

/**
 * Extrae entradas de un archivo ZIP (.xlsx) en memoria usando únicamente el módulo nativo `zlib` de Node.js.
 */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>()
  // Buscar End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) throw new Error('Archivo .xlsx inválido (no se encontró directorio ZIP)')

  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  let ptr = cdOffset

  for (let i = 0; i < totalEntries && ptr < buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break
    const method = buf.readUInt16LE(ptr + 10)
    const compSize = buf.readUInt32LE(ptr + 20)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localHeaderOffset = buf.readUInt32LE(ptr + 42)
    const fileName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8')

    if (buf.readUInt32LE(localHeaderOffset) === 0x04034b50) {
      const lNameLen = buf.readUInt16LE(localHeaderOffset + 26)
      const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen
      const compData = buf.subarray(dataStart, dataStart + compSize)
      if (method === 0) {
        entries.set(fileName, compData)
      } else if (method === 8) {
        entries.set(fileName, zlib.inflateRawSync(compData))
      }
    }
    ptr += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

function colLettersToIndex(col: string): number {
  let idx = 0
  for (let i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64)
  }
  return idx - 1
}

/**
 * Lee la primera hoja de un archivo Excel (.xlsx) y devuelve una matriz string[][].
 */
export function parseXlsxFile(filePath: Buffer | string): string[][] {
  const buf = typeof filePath === 'string' ? fs.readFileSync(filePath) : filePath
  const entries = readZipEntries(buf)

  const shared: string[] = []
  const sharedBuf = entries.get('xl/sharedStrings.xml')
  if (sharedBuf) {
    const xml = sharedBuf.toString('utf8')
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g
    let m: RegExpExecArray | null
    while ((m = siRegex.exec(xml)) !== null) {
      const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g
      let tm: RegExpExecArray | null
      let parts = ''
      while ((tm = tRegex.exec(m[1])) !== null) {
        parts += decodeXmlEntities(tm[1])
      }
      shared.push(parts)
    }
  }

  const sheetKey =
    Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()[0] || ''
  const sheetBuf = entries.get(sheetKey)
  if (!sheetBuf) throw new Error('No se encontró ninguna hoja de cálculo en el archivo .xlsx')

  const sheetXml = sheetBuf.toString('utf8')
  const rows: string[][] = []
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g
  let rm: RegExpExecArray | null
  while ((rm = rowRegex.exec(sheetXml)) !== null) {
    const rowCells: string[] = []
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g
    let cm: RegExpExecArray | null
    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1]
      const inner = cm[2]
      const refMatch = /\br="([A-Z]+)\d+"/.exec(attrs)
      const typeMatch = /\bt="([^"]+)"/.exec(attrs)
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowCells.length
      const cellType = typeMatch ? typeMatch[1] : ''
      let val = ''
      if (cellType === 'inlineStr') {
        const tMatch = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/.exec(inner)
        val = tMatch ? decodeXmlEntities(tMatch[1]) : ''
      } else {
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(inner)
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : ''
        if (cellType === 's' && rawVal !== '' && !isNaN(Number(rawVal))) {
          val = shared[Number(rawVal)] ?? rawVal
        } else {
          val = rawVal
        }
      }
      while (rowCells.length <= colIdx) rowCells.push('')
      rowCells[colIdx] = val.trim()
    }
    if (rowCells.some((c) => c !== '')) {
      rows.push(rowCells)
    }
  }
  return rows
}

/**
 * Parser CSV compatible con RFC 4180: respeta comillas, comillas escapadas ("")
 * y saltos de línea/comas dentro de los campos.
 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function detectDelimiter(firstLine: string): string {
  let commas = 0
  let semis = 0
  let inQuotes = false
  for (const c of firstLine) {
    if (c === '"') inQuotes = !inQuotes
    else if (!inQuotes && c === ',') commas++
    else if (!inQuotes && c === ';') semis++
  }
  return semis > commas ? ';' : ','
}

function cleanTitle(title: string): string {
  return title
    .replace(
      /^\s*The budget for your Ad-Set is too low\.?\s*It must be at least \$?\d+(?:[.,]\d+)?\s*(?:per day|por día)\.?\s*/i,
      ''
    )
    .trim()
}

const MIN_QTY = 4
const MAX_QTY = 30
const SOLD_OUT_RATIO = 0.12

function randomQty(): number {
  if (Math.random() < SOLD_OUT_RATIO) return 0
  return Math.floor(Math.random() * (MAX_QTY - MIN_QTY + 1)) + MIN_QTY
}

function distributeStock(count: number): number[] {
  if (count <= 0) return []
  const out: number[] = []
  let totalUnits = 0
  for (let i = 0; i < count; i++) {
    const q = randomQty()
    totalUnits += q
    out.push(q)
  }
  if (totalUnits === 0) out[0] = 12
  return out
}

type GroupProduct = {
  key: string
  sku: string
  barcode: string | null
  name: string
  description: string | null
  image: string | null
  link: string | null
  brand: string | null
  costPrice: number
  price: number
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
  metaObj?: Record<string, unknown>
  variants: Map<
    string,
    { size: string | null; color: string | null; price: number; customSku?: string | null; explicitQty?: number | null }
  >
}

function normalizeHeader(s: string): string {
  return s
    .trim()
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function cleanNumericCode(v: string): string {
  return v.trim().replace(/\.0+$/, '')
}

/**
 * Importa catálogos tanto de Calzado (.xlsx / .csv con Marca, Codigo Madre, Modelo, Serie, Estilo, Corte, Suela, Numeracion)
 * como de Facebook (.csv con item_group_id).
 */
export async function importCsvFb(params: { tenantId: string; warehouseId: string; csvPath: string }) {
  const db = getDb()
  const cwd = process.cwd()
  const appPath = app.isPackaged ? process.resourcesPath : cwd
  const rawInputPath = params.csvPath.trim()
  const candidates = [
    path.isAbsolute(rawInputPath) ? rawInputPath : path.join(cwd, rawInputPath),
    path.join(cwd, 'referencias', rawInputPath),
    path.join(appPath, rawInputPath),
    path.join(appPath, 'referencias', rawInputPath),
    path.join(appPath, 'resources', rawInputPath)
  ]
  const file = candidates.find((c) => fs.existsSync(c))
  if (!file) throw new Error(`Archivo de catálogo no encontrado: ${params.csvPath}`)

  const isXlsx = /\.xlsx$/i.test(file)
  let sep = isXlsx ? 'XLSX' : ','
  let rows: string[][]
  if (isXlsx) {
    rows = parseXlsxFile(file)
  } else {
    const raw = fs.readFileSync(file, 'utf8')
    const firstLine = raw.split(/\r?\n/, 1)[0] || ''
    sep = detectDelimiter(firstLine)
    rows = parseCsv(raw, sep).filter((r) => r.some((c) => c && c.trim()))
  }
  if (rows.length < 2) throw new Error('Archivo vacío o sin datos')

  const header = rows[0].map(normalizeHeader)
  const idx = (name: string) => header.findIndex((h) => h === normalizeHeader(name))
  const get = (row: string[], keys: string[]) => {
    for (const k of keys) {
      const i = idx(k)
      if (i >= 0 && row[i] != null) {
        const v = String(row[i]).trim()
        if (v) return v
      }
    }
    return ''
  }

  // Detectar si es el Catálogo de Calzado Excel (Marca + Codigo Madre / Estilo / Numeracion)
  const isShoeCatalog =
    idx('codigo madre') >= 0 ||
    (idx('marca') >= 0 && idx('estilo') >= 0 && (idx('corte') >= 0 || idx('numeracion') >= 0))

  const groups = new Map<string, GroupProduct>()
  let skipped = 0
  let total = 0

  if (isShoeCatalog) {
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]
      if (row.length < 2) {
        skipped++
        continue
      }
      total++
      const marca = get(row, ['marca', 'brand']) || 'General'
      const codigoMadre = cleanNumericCode(get(row, ['codigo madre', 'internal_code']))
      const subCodigo = cleanNumericCode(get(row, ['modelo - o sub codigo', 'modelo', 'sub codigo']))
      const serie = get(row, ['serie', 'barcode', 'sku'])
      const sucNom = get(row, ['suc_nom', 'sucursal'])
      const talla = cleanNumericCode(get(row, ['talla', 'size']))
      const paresRaw = parseFloat(get(row, ['pares', 'qty', 'cantidad']))
      const pares = !isNaN(paresRaw) && paresRaw >= 0 ? paresRaw : 1
      const genero = get(row, ['genero'])
      const tipo = get(row, ['tipo', 'sublinea']) || 'Calzado'
      const estilo = cleanNumericCode(get(row, ['estilo', 'style_code']))
      const linea = get(row, ['linea'])
      const colorCor = get(row, ['colorcor', 'color'])
      const corte = get(row, ['corte', 'material_upper'])
      const forro = get(row, ['forro', 'material_lining'])
      const suelaNombre = get(row, ['suelanombre'])
      const suelaMaterial = get(row, ['suelamaterial', 'suela', 'material_sole'])
      const colorSue = get(row, ['colorsue'])
      const numeracion = get(row, ['numeracion', 'corrida', 'size_range'])

      // Precios sugeridos por defecto si el Excel de catálogo de existencias no trae columna de precio
      const explicitCost = parsePrice(get(row, ['costo', 'cost_price', 'precio s/d']))
      const explicitPrice = parsePrice(get(row, ['precio', 'sale_price', 'precio venta']))
      const defaultCost = explicitCost > 0 ? explicitCost : 180
      const defaultSalePrice = explicitPrice > 0 ? explicitPrice : 349

      // Agrupamos por SubCódigo (Modelo-Color-Corrida) o combinación Marca+CodigoMadre+Estilo+Color+Numeracion
      const groupKey = subCodigo
        ? `MOD-${subCodigo}`
        : [marca, codigoMadre, estilo, colorCor, numeracion].filter(Boolean).join('-') || `SHOE-${i}`

      const modelRoot = serie ? serie.replace(/R\d+S\d+$/i, '') : subCodigo || codigoMadre

      let g = groups.get(groupKey)
      if (!g) {
        const displayName = [marca, tipo, estilo && `Est. ${estilo}`, colorCor, numeracion && `(${numeracion})`]
          .filter(Boolean)
          .join(' ')
        g = {
          key: groupKey,
          sku: groupKey,
          barcode: serie || ean13FromSku(groupKey),
          name: displayName || groupKey,
          description: [
            genero && `Género: ${genero}`,
            corte && `Corte: ${corte}`,
            forro && `Forro: ${forro}`,
            suelaMaterial && `Suela: ${suelaMaterial}`,
            codigoMadre && `Cód. Madre: ${codigoMadre}`
          ]
            .filter(Boolean)
            .join(' · '),
          image: null,
          link: null,
          brand: marca,
          costPrice: defaultCost,
          price: defaultSalePrice,
          labelLine: linea || marca,
          labelSubline: tipo,
          styleCode: estilo,
          sizeRange: numeracion,
          materialUpper: corte,
          materialLining: forro,
          materialSole: suelaMaterial || suelaNombre,
          modelCode: modelRoot,
          internalCode: codigoMadre || subCodigo,
          metaObj: {
            marca,
            codigoMadre,
            subCodigo,
            sucNom,
            genero,
            tipo,
            estilo,
            linea,
            colorCor,
            corte,
            forro,
            suelaNombre,
            suelaMaterial,
            colorSue,
            numeracion
          },
          variants: new Map()
        }
        groups.set(groupKey, g)
      }

      if (talla || colorCor) {
        const comboKey = `${talla}||${colorCor}`
        const existingVar = g.variants.get(comboKey)
        if (existingVar) {
          existingVar.explicitQty = (existingVar.explicitQty || 0) + pares
        } else {
          g.variants.set(comboKey, {
            size: talla || null,
            color: colorCor || null,
            price: defaultSalePrice,
            customSku: serie || null,
            explicitQty: pares
          })
        }
      }
    }
  } else {
    const hasGroups = idx('item_group_id') >= 0
    const hasDimensions = idx('size') >= 0 || idx('color') >= 0 || idx('talla') >= 0

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]
      if (row.length < 2) {
        skipped++
        continue
      }
      total++
      const id = get(row, ['id', 'sku', 'codigo', 'model'])
      const groupId = hasGroups ? get(row, ['item_group_id']) : ''
      const link = get(row, ['link'])
      const key = groupId || id || link || `SKU-${i}`
      const sku = key
      const title = cleanTitle(get(row, ['title', 'nombre', 'name']))
      const price = parsePrice(get(row, ['price', 'precio', 'sale_price']))

      let g = groups.get(key)
      if (!g) {
        g = {
          key,
          sku,
          barcode: ean13FromSku(sku),
          name: title || sku,
          description: get(row, ['description', 'descripcion']) || null,
          image: get(row, ['image_link', 'image', 'imagen']) || null,
          link: link || null,
          brand: get(row, ['brand', 'marca']) || null,
          costPrice: 0,
          price,
          variants: new Map()
        }
        groups.set(key, g)
      } else {
        if (!g.description) g.description = get(row, ['description', 'descripcion']) || null
        if (!g.image) g.image = get(row, ['image_link', 'image', 'imagen']) || null
      }

      const size = get(row, ['size', 'talla'])
      const color = get(row, ['color', 'colour'])
      if (hasDimensions && (size || color)) {
        const comboKey = `${size}||${color}`
        if (!g.variants.has(comboKey)) {
          g.variants.set(comboKey, { size: size || null, color: color || null, price })
        }
      }

      if (price > 0 && (g.price <= 0 || price < g.price)) g.price = price
    }
  }

  let inserted = 0
  let updated = 0
  let variantsCreated = 0

  const insertVariant = db.prepare(
    `INSERT INTO product_variants (id, tenant_id, product_id, size, color, sku, price_override, is_active, created_at, updated_at, version)
     VALUES (?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
  )
  const findVariant = db.prepare(
    "SELECT id FROM product_variants WHERE product_id=? AND IFNULL(size,'')=? AND IFNULL(color,'')=?"
  )
  const updateVariant = db.prepare(
    "UPDATE product_variants SET price_override=?, sku=COALESCE(?, sku), updated_at=datetime('now','utc'), version=version+1 WHERE id=?"
  )

  const trx = db.transaction(() => {
    for (const g of groups.values()) {
      const before = db
        .prepare('SELECT id FROM products WHERE tenant_id=? AND sku=?')
        .get(params.tenantId, g.sku) as { id: string } | undefined
      const prodId = uuidv4()
      upsertProduct({
        id: prodId,
        tenantId: params.tenantId,
        sku: g.sku,
        barcode: g.barcode || ean13FromSku(g.sku),
        name: g.name,
        description: g.description,
        costPrice: g.costPrice || 0,
        salePrice: g.price,
        externalId: g.key,
        externalType: isShoeCatalog ? 'excel_catalog' : 'facebook',
        meta: JSON.stringify(g.metaObj || { link: g.link, image: g.image, brand: g.brand }),
        imageUrl: g.image,
        hasVariants: g.variants.size > 0 || undefined,
        labelLine: g.labelLine,
        labelSubline: g.labelSubline,
        styleCode: g.styleCode,
        sizeRange: g.sizeRange,
        materialUpper: g.materialUpper,
        materialLining: g.materialLining,
        materialSole: g.materialSole,
        modelCode: g.modelCode,
        internalCode: g.internalCode
      })
      const pid = before ? before.id : prodId
      if (before) updated++
      else inserted++

      if (g.variants.size > 0) {
        db.prepare("DELETE FROM inventory WHERE tenant_id=? AND product_id=? AND variant_id=''").run(
          params.tenantId,
          pid
        )

        const ordered = [...g.variants.values()].sort(
          (a, b) =>
            (parseFloat(a.size || '') || 0) - (parseFloat(b.size || '') || 0) ||
            (a.color || '').localeCompare(b.color || '')
        )
        const comboStock = distributeStock(ordered.length)
        for (let ci = 0; ci < ordered.length; ci++) {
          const combo = ordered[ci]
          const found = findVariant.get(pid, combo.size || '', combo.color || '') as { id: string } | undefined
          let variantId: string
          const vSku = combo.customSku || variantSku(g.sku, combo.size, combo.color)
          if (found) {
            variantId = found.id
            updateVariant.run(combo.price, combo.customSku || null, variantId)
          } else {
            variantId = uuidv4()
            insertVariant.run(
              variantId,
              params.tenantId,
              pid,
              combo.size,
              combo.color,
              vSku,
              combo.price
            )
            variantsCreated++
          }
          setInventory({
            id: uuidv4(),
            tenantId: params.tenantId,
            warehouseId: params.warehouseId,
            productId: pid,
            variantId,
            qty: combo.explicitQty != null ? combo.explicitQty : comboStock[ci]
          })
        }
      } else {
        const qty = randomQty()
        setInventory({
          id: uuidv4(),
          tenantId: params.tenantId,
          warehouseId: params.warehouseId,
          productId: pid,
          qty
        })
      }
    }
  })

  trx()
  return {
    inserted,
    updated,
    skipped,
    variantsCreated,
    total,
    products: groups.size,
    file,
    sep,
    header
  }
}
