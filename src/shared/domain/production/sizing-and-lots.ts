/**
 * Reglas puras de dominio de manufactura de calzado (SRP / DIP):
 * generación de corridas de medios puntos, parcialidades, consolidación de lotes y talonario 0..999.
 */

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100

export function generateHalfSizes(from: number, to: number): string[] {
  const result: string[] = []
  for (let s = from; s <= to; s += 0.5) {
    result.push(Number.isInteger(s) ? String(s) : s.toFixed(1))
  }
  return result
}

export function getDynamicSizesFromItems(
  items: ReadonlyArray<{ tallas?: Record<string, number | string> }>
): string[] {
  let min = Infinity
  let max = -Infinity
  for (const it of items) {
    for (const [sz, qty] of Object.entries(it.tallas || {})) {
      const n = Number(sz)
      const count = Number(qty) || 0
      if (!isNaN(n) && count > 0) {
        if (n < min) min = n
        if (n > max) max = n
      }
    }
  }
  if (min === Infinity || max === -Infinity) {
    return generateHalfSizes(15, 21)
  }
  return generateHalfSizes(min, max)
}

export function parsePartialities(raw: string, maxLen: number): Set<number> {
  const result = new Set<number>()
  if (!raw || !raw.trim()) return result
  const parts = raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-')
      const start = parseInt(startStr, 10)
      const end = parseInt(endStr, 10)
      if (!isNaN(start) && !isNaN(end)) {
        const from = Math.max(1, Math.min(start, end))
        const to = Math.min(maxLen, Math.max(start, end))
        for (let i = from; i <= to; i++) {
          result.add(i)
        }
      }
    } else {
      const num = parseInt(part, 10)
      if (!isNaN(num) && num >= 1 && num <= maxLen) {
        result.add(num)
      }
    }
  }
  return result
}

export function parseTallasJson(jsonStr?: string | null): Record<string, number> {
  if (!jsonStr) return {}
  try {
    const parsed = JSON.parse(jsonStr)
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed || {})) {
      const n = Number(v) || 0
      if (n > 0) out[k] = n
    }
    return out
  } catch {
    return {}
  }
}

export function calculateProductionLineTotals(params: {
  tallas?: Record<string, number> | null
  lotesCount?: number | null
  unitPrice?: number | null
}): {
  cleanTallas: Record<string, number>
  pairsPerLote: number
  lotesCount: number
  totalPairs: number
  unitPrice: number
  subtotal: number
} {
  const cleanTallas: Record<string, number> = {}
  let pairsPerLote = 0
  for (const [k, v] of Object.entries(params.tallas || {})) {
    const qty = Math.max(0, Math.trunc(Number(v) || 0))
    if (qty > 0) {
      cleanTallas[k] = qty
      pairsPerLote += qty
    }
  }
  const lotesCount = Math.max(1, Math.trunc(Number(params.lotesCount) || 1))
  const totalPairs = pairsPerLote * lotesCount
  const unitPrice = round2(Math.max(0, Number(params.unitPrice) || 0))
  const subtotal = round2(totalPairs * unitPrice)

  return {
    cleanTallas,
    pairsPerLote,
    lotesCount,
    totalPairs,
    unitPrice,
    subtotal
  }
}

export function buildModelConsolidationKey(item: {
  marca?: string
  estilo?: string
  modelo?: string
  color?: string
  materialCorte?: string
  materialForro?: string
  materialSuela?: string
}): string {
  const norm = (s?: string) =>
    (s || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ')
  return [
    norm(item.marca || 'NOVA KIDS'),
    norm(item.estilo || item.modelo),
    norm(item.color),
    norm(item.materialCorte),
    norm(item.materialForro),
    norm(item.materialSuela)
  ].join('|')
}

export function resolveNextCardTalonarioFolio(
  occupiedInWeek: ReadonlySet<number>,
  lastFolioNum?: number | null
): string {
  let nextNum =
    lastFolioNum !== undefined && lastFolioNum !== null && lastFolioNum >= 0 && lastFolioNum < 999
      ? lastFolioNum + 1
      : 1

  let attempts = 0
  while (occupiedInWeek.has(nextNum) && attempts < 1000) {
    nextNum = nextNum >= 999 ? 1 : nextNum + 1
    attempts++
  }

  return String(nextNum)
}
