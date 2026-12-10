import fs from 'fs'
import path from 'path'
import * as XLSX from 'xlsx'
import { workbookRowsToClipboardText } from '../../../shared/domain/technical-sheets'
import type {
  ParsedWorkbookSheet,
  ParseTechnicalSheetsWorkbookResult
} from '../../../shared/types/contracts/technical-sheets.contract'

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp'
}

const MAX_OTHER_IMAGES = 6

interface CfbLike {
  FullPaths: string[]
  FileIndex: Array<{ content?: Uint8Array | number[] }>
}

interface AnchorImage {
  row: number
  col: number
  media: string
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function readAttr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))
  return m ? decodeXml(m[1]) : ''
}

function resolveTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '')
  if (baseDir === 'xl' && target.startsWith('xl/')) return path.posix.normalize(target)
  return path.posix.normalize(path.posix.join(baseDir, target))
}

function readEntry(cfb: CfbLike, entryPath: string): Buffer | null {
  const idx = cfb.FullPaths.findIndex((p) => p.replace(/^Root Entry\//, '') === entryPath)
  if (idx < 0) return null
  const content = cfb.FileIndex[idx]?.content
  return content ? Buffer.from(content as Uint8Array) : null
}

function readText(cfb: CfbLike, entryPath: string): string {
  return readEntry(cfb, entryPath)?.toString('utf8') ?? ''
}

function parseRelationships(xml: string): Map<string, { target: string; type: string }> {
  const out = new Map<string, { target: string; type: string }>()
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = readAttr(m[0], 'Id')
    if (id) out.set(id, { target: readAttr(m[0], 'Target'), type: readAttr(m[0], 'Type') })
  }
  return out
}

/** Devuelve, por nombre de hoja, las im\u00e1genes incrustadas con su celda de anclaje. */
function extractSheetImages(buffer: Buffer): Map<string, AnchorImage[]> & { cfb?: CfbLike } {
  const result = new Map<string, AnchorImage[]>() as Map<string, AnchorImage[]> & { cfb?: CfbLike }
  const cfb = (XLSX as unknown as { CFB: { read: (b: Buffer, o: object) => CfbLike } }).CFB.read(
    buffer,
    { type: 'buffer' }
  )
  result.cfb = cfb

  const workbookXml = readText(cfb, 'xl/workbook.xml')
  const workbookRels = parseRelationships(readText(cfb, 'xl/_rels/workbook.xml.rels'))

  for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = readAttr(m[0], 'name')
    const rid = m[0].match(/\br:id="([^"]+)"/)?.[1] || readAttr(m[0], 'id')
    const sheetTarget = workbookRels.get(rid)?.target
    if (!name || !sheetTarget) continue

    const sheetPath = resolveTarget('xl', sheetTarget)
    const sheetDir = path.posix.dirname(sheetPath)
    const sheetRelsPath = `${sheetDir}/_rels/${path.posix.basename(sheetPath)}.rels`
    const sheetRels = parseRelationships(readText(cfb, sheetRelsPath))
    const drawingRel = [...sheetRels.values()].find((r) => /\/drawing$/.test(r.type))
    if (!drawingRel) continue

    const drawingPath = resolveTarget(sheetDir, drawingRel.target)
    const drawingDir = path.posix.dirname(drawingPath)
    const drawingXml = readText(cfb, drawingPath)
    const drawingRels = parseRelationships(
      readText(cfb, `${drawingDir}/_rels/${path.posix.basename(drawingPath)}.rels`)
    )

    const images: AnchorImage[] = []
    for (const a of drawingXml.matchAll(
      /<(?:\w+:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/(?:\w+:)?\1>/g
    )) {
      const block = a[0]
      if (/<(?:\w+:)?ext\b[^>]*\b(?:cx|cy)="0"\b/.test(block)) continue
      const embed = block.match(/:embed="([^"]+)"/)?.[1]
      if (!embed) continue
      const rel = drawingRels.get(embed)
      if (!rel) continue
      const fromBlock = block.match(/<(?:\w+:)?from>([\s\S]*?)<\/(?:\w+:)?from>/)?.[1] || ''
      const colMatch = fromBlock.match(/<(?:\w+:)?col>(\d+)<\/(?:\w+:)?col>/)
      const rowMatch = fromBlock.match(/<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/)
      images.push({
        col: colMatch ? Number(colMatch[1]) : 0,
        row: rowMatch ? Number(rowMatch[1]) : 0,
        media: resolveTarget(drawingDir, rel.target)
      })
    }
    result.set(name, images)
  }
  return result
}

function toDataUrl(cfb: CfbLike, mediaPath: string): string | null {
  const buf = readEntry(cfb, mediaPath)
  if (!buf || buf.length === 0) return null
  const ext = path.posix.extname(mediaPath).replace('.', '').toLowerCase()
  const mime = IMAGE_MIME[ext]
  if (!mime) return null
  return `data:${mime};base64,${buf.toString('base64')}`
}

function pickSheetImages(
  cfb: CfbLike,
  anchors: AnchorImage[]
): { finished?: string; other: string[] } {
  // Una misma imagen puede aparecer anclada varias veces: se conserva la primera por posici\u00f3n.
  const unique = new Map<string, AnchorImage>()
  for (const anchor of [...anchors].sort((a, b) => a.row - b.row || a.col - b.col)) {
    if (!unique.has(anchor.media)) unique.set(anchor.media, anchor)
  }
  const ordered = [...unique.values()]

  // La referencia principal est\u00e1 en la esquina superior izquierda ("COPIAR REFERENCIA").
  const reference =
    ordered.find((a) => a.row >= 3 && a.row <= 24 && a.col <= 3) ??
    ordered.find((a) => a.row <= 24 && a.col <= 3)
  const finished = reference ? toDataUrl(cfb, reference.media) || undefined : undefined

  const other: string[] = []
  for (const anchor of ordered) {
    if (reference && anchor.media === reference.media) continue
    const url = toDataUrl(cfb, anchor.media)
    if (url) other.push(url)
    if (other.length >= MAX_OTHER_IMAGES) break
  }
  return { finished, other }
}

/**
 * Lee un libro Excel de fichas t\u00e9cnicas: cada hoja es un modelo.
 * Devuelve el texto de cada hoja (para el parser de portapapeles) y sus im\u00e1genes incrustadas.
 */
export function readTechnicalSheetsWorkbook(filePath: string): ParseTechnicalSheetsWorkbookResult {
  const fileName = path.basename(filePath || '')
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, fileName, sheets: [], error: 'El archivo no existe o no es accesible.' }
  }

  try {
    const workbook = XLSX.readFile(filePath)
    const ext = path.extname(filePath).toLowerCase()

    let imagesBySheet: (Map<string, AnchorImage[]> & { cfb?: CfbLike }) | null = null
    if (ext === '.xlsx' || ext === '.xlsm') {
      try {
        imagesBySheet = extractSheetImages(fs.readFileSync(filePath))
      } catch {
        imagesBySheet = null
      }
    }

    const sheets: ParsedWorkbookSheet[] = []
    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName]
      if (!ws) continue
      const rows = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        defval: '',
        raw: false
      }) as unknown[][]
      const hasContent = rows.some((r) => r.some((c) => String(c ?? '').trim() !== ''))
      if (!hasContent) continue

      const anchors = imagesBySheet?.get(sheetName) || []
      const images =
        imagesBySheet?.cfb && anchors.length > 0
          ? pickSheetImages(imagesBySheet.cfb, anchors)
          : { other: [] as string[] }

      sheets.push({ sheetName, text: workbookRowsToClipboardText(rows), images })
    }

    return { ok: true, fileName, sheets }
  } catch (err) {
    return {
      ok: false,
      fileName,
      sheets: [],
      error: `No se pudo leer el archivo Excel: ${err instanceof Error ? err.message : String(err)}`
    }
  }
}
