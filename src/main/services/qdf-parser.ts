import fs from 'node:fs'

import type { LabelElement } from '@shared/types/labels.types'

const MIL_TO_MM = 0.0254
const HEADER_SEPARATOR = Buffer.from([0x1a, 0x08, 0x01, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00])

const FIELD_MAP: Record<string, keyof LabelElement | string> = {
  'order number': 'sku',
  'sku': 'sku',
  'style': 'styleCode',
  'style number': 'styleCode',
  'estilo': 'styleCode',
  'modelo': 'modelCode',
  'model': 'modelCode',
  'size': 'size',
  'talla': 'size',
  'color': 'color',
  'width': 'sizeRange',
  'corrida': 'sizeRange',
  'style description': 'productName',
  'descripcion': 'productName',
  'descripción': 'productName',
  'nombre': 'productName',
  'barcode sku': 'barcode',
  'barcode': 'barcode',
  'codigo de barras': 'barcode',
  'código de barras': 'barcode',
  'barcode descriptor': 'sku',
  'vendor name': 'labelSubline',
  'total amount': 'effectivePrice',
  'precio': 'effectivePrice',
  'total amount1': 'salePrice',
  'corte': 'materialUpper',
  'forro': 'materialLining',
  'suela': 'materialSole',
  'lote': 'internalCode',
  'case': 'warehouseName',
  'sucursal': 'warehouseName',
  'almacen': 'warehouseName',
  'almacén': 'warehouseName',
  'qty': 'quantityAvailable',
  'cantidad': 'quantityAvailable',
  'picture': 'imageUrl',
  'imagen': 'imageUrl'
}

type QdfObjectType = 'text' | 'barcode' | 'image' | 'rect' | 'line'

interface QdfObject {
  offset: number
  type: QdfObjectType
  name: string
  nameEnd: number
}

interface LenString {
  value: string
  end: number
}

export interface ParsedQdf {
  title: string
  company: string
  printer: string | null
  port: string | null
  dataSource: string | null
  sheet: string | null
  elements: LabelElement[]
  sourceFields: string[]
  widthMm: number
  heightMm: number
  warnings: string[]
}

const OBJECT_MARKERS: Record<string, QdfObjectType> = {
  '0b000400': 'text',
  '11000300': 'barcode',
  '09000700': 'image',
  '09000600': 'rect',
  '08000800': 'line'
}

const ROTATION_BY_CODE = [0, 270, 180, 90]

function decodeAnsi(buffer: Buffer, start: number, end: number): string {
  // Label Matrix .qdf files store strings in ANSI / Latin-1 (Windows-1252).
  // Decode as latin1 so accented Spanish characters (á, é, í, ó, ú, ñ, °, etc.) are preserved.
  return buffer.toString('latin1', start, end)
}

function isPrintable(value: string): boolean {
  return (
    value.length > 0 &&
    [...value].every((char) => {
      const code = char.charCodeAt(0)
      return (code >= 32 && code <= 126) || (code >= 160 && code <= 255) || code === 9 || code === 10 || code === 13
    })
  )
}

function readI32(buffer: Buffer, offset: number): number | null {
  if (offset < 0 || offset + 4 > buffer.length) return null
  return buffer.readInt32LE(offset)
}

function readU16(buffer: Buffer, offset: number): number | null {
  if (offset < 0 || offset + 2 > buffer.length) return null
  return buffer.readUInt16LE(offset)
}

function readLenString(buffer: Buffer, offset: number): LenString | null {
  const length = readI32(buffer, offset)
  if (length === null || length < 0 || length > 2000) return null
  const start = offset + 4
  if (start + length > buffer.length) return null
  const value = decodeAnsi(buffer, start, start + length)
  if (!isPrintable(value)) return null
  return { value, end: start + length }
}

function toMm(value: number | null, fallback: number): number {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 40000) return fallback
  return Math.round(value * MIL_TO_MM * 10) / 10
}

function readRotation(buffer: Buffer, offset: number): number | undefined {
  const value = readI32(buffer, offset)
  if (value === null || value < 0 || value > 3) return undefined
  return ROTATION_BY_CODE[value]
}

function findObjects(buffer: Buffer): QdfObject[] {
  const objects: QdfObject[] = []

  for (let offset = 0; offset + 24 < buffer.length; offset++) {
    const marker = buffer.toString('hex', offset, offset + 4)
    const type = OBJECT_MARKERS[marker]
    if (!type) continue

    if (buffer.readUInt32LE(offset + 4) !== 0) continue
    const nameLength = readI32(buffer, offset + 8)
    if (nameLength === null || nameLength < 1 || nameLength > 200) continue

    const nameStart = offset + 12
    if (nameStart + nameLength + 40 > buffer.length) continue
    const name = decodeAnsi(buffer, nameStart, nameStart + nameLength)
    if (!isPrintable(name)) continue

    objects.push({ offset, type, name, nameEnd: nameStart + nameLength })
  }

  return objects.filter((obj, index) => objects.findIndex((item) => Math.abs(item.offset - obj.offset) < 16) === index)
}

function extractStrings(buffer: Buffer): string[] {
  const result: string[] = []
  for (let offset = 0; offset + 4 < buffer.length;) {
    const len = readI32(buffer, offset)
    if (len !== null && len > 0 && len <= 2000 && offset + 4 + len <= buffer.length) {
      const candidate = decodeAnsi(buffer, offset + 4, offset + 4 + len)
      if (isPrintable(candidate)) {
        result.push(candidate)
        offset += 4 + len
        continue
      }
    }
    offset++
  }
  return result
}

function normalizeSourceField(value: string): string | null {
  const cleaned = value.trim().replace(/^\[|\]$/g, '').split('.').pop() || ''
  const key = cleaned.toLowerCase().replace(/\s+/g, ' ').trim()

  if (!key || key.length > 60) return null
  if (key.startsWith('hoja') || key.startsWith('sheet')) return null
  if (key === 'picture' || key === 'image') return 'imageUrl'
  return FIELD_MAP[key] || null
}

function detectSourceFields(strings: string[]): string[] {
  const fields = new Set<string>()

  for (const value of strings) {
    const sourceField = normalizeSourceField(value)
    if (sourceField) fields.add(sourceField)
  }

  return [...fields]
}

function sampleValuesFromHeader(strings: string[]): Map<string, string> {
  const samples = new Map<string, string>()
  const labels = new Map<string, string>()

  for (const [label, field] of Object.entries(FIELD_MAP)) labels.set(label.toLowerCase(), field)
  labels.delete('barcode descriptor')

  for (let index = 0; index < strings.length - 1; index++) {
    const label = strings[index].trim().toLowerCase()
    const field = labels.get(label)
    if (!field) continue

    const value = strings[index + 1].trim()
    if (!value || value.length > 60 || value.startsWith('[') || value.includes('\\')) continue
    samples.set(field, value)
  }

  return samples
}

function bindContent(value: string): { field?: string; staticText?: string } {
  const cleaned = value.trim().replace(/^["']|["']$/g, '')
  const fieldMatch = cleaned.match(/\[[^\]]+\.([^\]\.]+)\]/) || cleaned.match(/^\[([^\]]+)\]$/)
  const field = fieldMatch ? normalizeSourceField(fieldMatch[1]) : null

  if (field) return { field }
  if (cleaned && cleaned !== '""') return { staticText: cleaned }
  return {}
}

function readNullTerminated(buffer: Buffer, offset: number): string {
  let end = offset
  while (end < buffer.length && buffer[end] !== 0) end++
  if (end === offset) return ''
  const value = decodeAnsi(buffer, offset, end).trim()
  return isPrintable(value) ? value : ''
}

function metadataFromHeader(buffer: Buffer): Pick<ParsedQdf, 'title' | 'company' | 'printer' | 'port' | 'dataSource' | 'sheet'> {
  const strings = extractStrings(buffer)
  const headerEnd = buffer.indexOf(HEADER_SEPARATOR, 0x1e)
  const startMarker = buffer.indexOf(Buffer.from([0x0d, 0x0a]), 0)
  let title = 'Label Matrix'

  if (startMarker > 0 && headerEnd > startMarker) {
    const titleStart = startMarker + 2
    const titleEnd = buffer.indexOf(Buffer.from([0x0d, 0x0a]), titleStart)
    if (titleEnd > titleStart && titleEnd < headerEnd) {
      title = decodeAnsi(buffer, titleStart, titleEnd).trim() || title
    }
  }

  const company = headerEnd > 0 ? readNullTerminated(buffer, headerEnd + HEADER_SEPARATOR.length) : ''
  const printer =
    strings.find((value) => /^(tsc|zebra|brother|dymo|sato|honeywell|datamax)\b/i.test(value)) || null
  const port = strings.find((value) => /^(usb\d*|lpt\d*|com\d*|tcp)/i.test(value)) || null
  const dataSource =
    strings.find((value) => /DATABASE=|\.xls[xm]?$/i.test(value)) ||
    strings.find((value) => value.includes('\\') && value.includes('.xls')) ||
    null
  const sheet =
    strings.find((value) => /^[^\s\]]+\$$/.test(value)) ||
    (strings.find((value) => value.includes('$.'))?.match(/\[([^\]$]+)\$/) || [])[1] ||
    null

  return {
    title: title || 'Label Matrix',
    company: company || '',
    printer,
    port,
    dataSource: dataSource ? dataSource.replace(/^Excel[^;]*;/i, '') : null,
    sheet: sheet ? (sheet.endsWith('$') ? sheet : `${sheet}$`) : null
  }
}

function buildTextElement(
  buffer: Buffer,
  object: QdfObject,
  name: string,
  sourceFields: string[],
  samples: Map<string, string>,
  warnings: string[]
): LabelElement | null {
  const content = readLenString(buffer, object.nameEnd + 36)
  if (!content) return null

  const x = toMm(readI32(buffer, object.nameEnd + 12), 10)
  const rawY = toMm(readI32(buffer, object.nameEnd + 16), 10)
  const rotation = readRotation(buffer, object.nameEnd + 24)

  const fontString = readLenString(buffer, content.end + 8)
  const sizeRaw = fontString ? readU16(buffer, fontString.end) : null
  const fontSize = sizeRaw !== null && sizeRaw >= 20 && sizeRaw <= 500 ? Math.round(sizeRaw / 10) : 9

  const binding = bindContent(content.value)
  const visible =
    binding.staticText || (binding.field ? samples.get(binding.field) : undefined) || binding.field || sourceFields.join(' ') || content.value
  const estimatedWidth = Math.max(8, Math.min(150, visible.length * fontSize * 0.4))
  const estimatedHeight = fontSize * 0.45 + 2
  const quarterTurn = rotation === 90 || rotation === 270
  const width = Math.round((quarterTurn ? estimatedHeight : estimatedWidth) * 10) / 10
  const height = Math.round((quarterTurn ? estimatedWidth : estimatedHeight) * 10) / 10
  const y = rotation === 270 ? Math.max(0, Math.round((rawY - height) * 10) / 10) : rawY

  if (rotation !== undefined && rotation !== 0) {
    warnings.push(`${name}: rotación ${rotation}° detectada en el QDF`)
  }

  return {
    id: `qdf-${object.offset}`,
    type: 'text',
    name,
    x,
    y,
    width,
    height,
    ...binding,
    fontFamily: fontString?.value || 'Arial',
    fontSize,
    fontWeight: 'normal',
    color: '#000000',
    textAlign: 'left',
    ...(rotation !== undefined ? { rotation } : {})
  }
}

function buildBarcodeElement(
  buffer: Buffer,
  object: QdfObject,
  name: string,
  sourceFields: string[],
  samples: Map<string, string>,
  warnings: string[]
): LabelElement | null {
  const content = readLenString(buffer, object.nameEnd + 36)
  if (!content) return null

  const x = toMm(readI32(buffer, object.nameEnd + 12), 10)
  const rawY = toMm(readI32(buffer, object.nameEnd + 16), 10)
  const rotation = readRotation(buffer, object.nameEnd + 24)

  const binding = bindContent(content.value)
  const visible =
    binding.staticText || (binding.field ? samples.get(binding.field) : undefined) || binding.field || sourceFields.join(' ') || content.value
  const estimatedWidth = Math.max(80, Math.min(120, visible.length * 7))
  const quarterTurn = rotation === 90 || rotation === 270
  const width = Math.round((quarterTurn ? 14 : estimatedWidth) * 10) / 10
  const height = Math.round((quarterTurn ? estimatedWidth : 14) * 10) / 10
  const y = rotation === 270 ? Math.max(0, Math.round((rawY - height) * 10) / 10) : rawY

  if (rotation !== undefined && rotation !== 0) {
    warnings.push(`${name}: rotación ${rotation}° detectada en el QDF`)
  }

  return {
    id: `qdf-${object.offset}`,
    type: 'barcode',
    name,
    x,
    y,
    width,
    height,
    ...binding,
    barcodeType: 'code128',
    showHumanReadable: true,
    fontSize: 8,
    ...(rotation !== undefined ? { rotation } : {})
  }
}

function buildImageElement(buffer: Buffer, object: QdfObject, name: string): LabelElement {
  const x = toMm(readI32(buffer, object.nameEnd + 12), 10)
  const y = toMm(readI32(buffer, object.nameEnd + 16), 10)
  const width = toMm(readI32(buffer, object.nameEnd + 24), 30)
  const height = toMm(readI32(buffer, object.nameEnd + 28), 20)
  const sheet = readLenString(buffer, object.nameEnd + 52)?.value
  const fieldName = readLenString(buffer, object.nameEnd + 66)?.value
  const binding = fieldName ? bindContent(`[${sheet || 'Hoja1$'}.${fieldName}]`) : {}

  return {
    id: `qdf-${object.offset}`,
    type: 'image',
    name,
    x,
    y,
    width,
    height,
    ...binding,
    imageFit: 'contain'
  }
}

function buildShapeElement(buffer: Buffer, object: QdfObject, name: string): LabelElement {
  const x1 = readI32(buffer, object.nameEnd + 12) || 0
  const y1 = readI32(buffer, object.nameEnd + 16) || 0
  const x2 = readI32(buffer, object.nameEnd + 20) || 0
  const y2 = readI32(buffer, object.nameEnd + 24) || 0
  const borderWidth = Math.max(0.1, toMm(readI32(buffer, object.nameEnd + 28), 10))
  const x = Math.round(Math.min(x1, x2) * MIL_TO_MM * 10) / 10
  const y = Math.round(Math.min(y1, y2) * MIL_TO_MM * 10) / 10
  const width = Math.round(Math.abs(x2 - x1) * MIL_TO_MM * 10) / 10
  const height = Math.round(Math.abs(y2 - y1) * MIL_TO_MM * 10) / 10

  const shared = {
    id: `qdf-${object.offset}`,
    name,
    x,
    y,
    width,
    height,
    borderColor: '#000000',
    borderWidth
  }

  if (object.type === 'rect') {
    return { ...shared, type: 'rect', backgroundColor: 'transparent' }
  }

  return {
    ...shared,
    type: 'line',
    lineOrientation: Math.abs(x2 - x1) < Math.abs(y2 - y1) ? 'vertical' : 'horizontal'
  }
}

function dimensionsFromHeader(buffer: Buffer, objects: QdfObject[]): { widthMm: number; heightMm: number } {
  const limit = Math.min(buffer.length, 0xc00)
  let rawMaxX = 0
  let rawMaxY = 0

  for (const object of objects) {
    const x = Math.abs(readI32(buffer, object.nameEnd + 12) || 0)
    const y = Math.abs(readI32(buffer, object.nameEnd + 16) || 0)
    rawMaxX = Math.max(rawMaxX, x)
    rawMaxY = Math.max(rawMaxY, y)

    if (object.type === 'rect' || object.type === 'line') {
      rawMaxX = Math.max(rawMaxX, Math.abs(readI32(buffer, object.nameEnd + 20) || 0))
      rawMaxY = Math.max(rawMaxY, Math.abs(readI32(buffer, object.nameEnd + 24) || 0))
    }
  }

  const maxElementX = Math.max(25, toMm(rawMaxX, 25))
  const maxElementY = Math.max(25, toMm(rawMaxY, 25))
  const preciseMm = (mils: number) => Math.round(mils * MIL_TO_MM * 100) / 100

  let best: { width: number; height: number; score: number } | null = null

  for (let offset = 0x1e; offset + 8 <= limit; offset++) {
    const first = buffer.readInt32LE(offset)
    const second = buffer.readInt32LE(offset + 4)
    if (first < 500 || first > 12000 || second < 500 || second > 12000) continue
    if (Math.abs(first - second) < 100) continue

    const firstMm = preciseMm(first)
    const secondMm = preciseMm(second)
    const score = Math.min(
      Math.abs(firstMm - maxElementX) + Math.abs(secondMm - maxElementY),
      Math.abs(secondMm - maxElementX) + Math.abs(firstMm - maxElementY)
    )

    if (!best || score < best.score) {
      best = { width: Math.max(firstMm, secondMm), height: Math.min(firstMm, secondMm), score }
    }
  }

  const longSide = best?.width ?? Math.min(220, maxElementY + 6)
  const shortSide = best?.height ?? Math.min(220, maxElementX + 6)
  const isLandscape = maxElementX >= maxElementY

  return {
    widthMm: isLandscape ? longSide : shortSide,
    heightMm: isLandscape ? shortSide : longSide
  }
}

export function parseQdfFile(filePath: string): ParsedQdf {
  const buffer = fs.readFileSync(filePath)
  const warnings: string[] = []
  const objects = findObjects(buffer)
  const strings = extractStrings(buffer)
  const sourceFields = detectSourceFields(strings)
  const samples = sampleValuesFromHeader(strings)

  if (!buffer.includes(HEADER_SEPARATOR)) {
    warnings.push('No se encontró el separador de cabecera QDF esperado')
  }
  if (objects.length === 0) {
    warnings.push('No se encontraron objetos QDF reconocibles')
  }

  const elements: LabelElement[] = []

  for (const object of objects) {
    let element: LabelElement | null = null

    switch (object.type) {
      case 'text':
        element = buildTextElement(buffer, object, object.name, sourceFields, samples, warnings)
        break
      case 'barcode':
        element = buildBarcodeElement(buffer, object, object.name, sourceFields, samples, warnings)
        break
      case 'image':
        element = buildImageElement(buffer, object, object.name)
        break
      case 'rect':
      case 'line':
        element = buildShapeElement(buffer, object, object.name)
        break
    }

    if (element) elements.push(element)
    else warnings.push(`No se pudo interpretar el objeto ${object.name}`)
  }

  if (sourceFields.length === 0) {
    warnings.push('No se detectaron campos de datos dinámicos en el QDF')
  }

  const { widthMm, heightMm } = dimensionsFromHeader(buffer, objects)

  return {
    ...metadataFromHeader(buffer),
    elements,
    sourceFields,
    widthMm,
    heightMm,
    warnings
  }
}
