/**
 * Generación de códigos de barras EAN-13 sin dependencias.
 *
 * EAN-13 es 100% algorítmico (no necesita tabla de caracteres por producto):
 *  - el dígito verificador se calcula,
 *  - el patrón de barras sale de las tablas L/G/R y la tabla de paridad del
 *    primer dígito.
 * Así cada producto puede tener un código válido e imprimible offline.
 *
 * Vive en shared/ porque lo usan el importador (proceso main) y la interfaz.
 */

// Patrones de los dígitos en cada juego (7 módulos por dígito).
const L_PATTERN = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011'
]
const G_PATTERN = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111'
]
const R_PATTERN = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100'
]

// Paridad de la mitad izquierda según el primer dígito (O = juego L, E = juego G).
const PARITY = [
  'OOOOOO', 'OOEOEE', 'OOEEOE', 'OOEEEO', 'OEOOEE',
  'OEEOOE', 'OEEEOO', 'OEOEOE', 'OEOEEO', 'OEEOEO'
]

/** Dígito verificador EAN-13 (pesos 1 y 3 alternados desde la izquierda). */
export function ean13CheckDigit(base12: string): number {
  const digits = base12.replace(/\D/g, '').padStart(12, '0').slice(0, 12)
  let sum = 0
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3)
  }
  return (10 - (sum % 10)) % 10
}

/** Completa un número de 12 dígitos con su dígito verificador. */
export function toEan13(base12: string): string {
  const digits = base12.replace(/\D/g, '').padStart(12, '0').slice(0, 12)
  return digits + String(ean13CheckDigit(digits))
}

/** Valida un EAN-13 completo (13 dígitos con verificador correcto). */
export function isValidEan13(code: string): boolean {
  const clean = (code || '').replace(/\D/g, '')
  if (clean.length !== 13) return false
  return ean13CheckDigit(clean.slice(0, 12)) === Number(clean[12])
}

/**
 * Código determinista para un producto: mismo SKU -> mismo código.
 * Prefijo 200 (rango interno) + 9 dígitos derivados del SKU + largo del SKU.
 */
export function ean13FromSku(sku: string, prefix = '200'): string {
  const clean = (sku || 'PRODUCTO').toUpperCase()
  let hash = 5381
  for (let i = 0; i < clean.length; i++) {
    hash = ((hash << 5) + hash + clean.charCodeAt(i)) >>> 0
  }
  const body = String(hash % 1000000000).padStart(9, '0')
  const extra = String(clean.length % 10)
  return toEan13(`${prefix}${body}${extra}`)
}

/** Devuelve la cadena de 95 módulos ('1' = barra, '0' = espacio). */
export function ean13Modules(code: string): string {
  const clean = (code || '').replace(/\D/g, '')
  if (clean.length !== 13) throw new Error(`EAN-13 inválido: ${code}`)
  const parity = PARITY[Number(clean[0])]
  let out = '101'
  for (let i = 0; i < 6; i++) {
    const d = Number(clean[i + 1])
    out += parity[i] === 'O' ? L_PATTERN[d] : G_PATTERN[d]
  }
  out += '01010'
  for (let i = 0; i < 6; i++) {
    out += R_PATTERN[Number(clean[i + 7])]
  }
  out += '101'
  return out
}

export type BarcodeBar = { x: number; width: number }

export type BarcodeGeometry = { bars: BarcodeBar[]; width: number; height: number }

/**
 * Convierte una cadena de módulos ('1' = barra, '0' = espacio) en barras con
 * coordenadas listas para SVG. Une barras contiguas para reducir nodos.
 */
export function modulesToBars(modules: string, moduleWidth = 2, height = 60): BarcodeGeometry {
  const bars: BarcodeBar[] = []
  let run = 0
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] === '1') {
      run++
    } else if (run > 0) {
      bars.push({ x: (i - run) * moduleWidth, width: run * moduleWidth })
      run = 0
    }
  }
  if (run > 0) bars.push({ x: (modules.length - run) * moduleWidth, width: run * moduleWidth })
  return { bars, width: modules.length * moduleWidth, height }
}

/** Convierte el código EAN-13 en barras con coordenadas listas para SVG. */
export function ean13Bars(code: string, moduleWidth = 2, height = 60): BarcodeGeometry {
  return modulesToBars(ean13Modules(code), moduleWidth, height)
}

// ---------------------------------------------------------------------------
// Code 128 (subconjuntos B y C). Sirve para códigos alfanuméricos que no caben
// en un EAN-13. Cada símbolo son 11 módulos (barra/espacio alternados que
// empiezan por barra); el símbolo de parada (106) son 13 módulos.
// ---------------------------------------------------------------------------
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
]

/** ¿La cadena se puede codificar en Code 128 (subconjunto B)? */
export function isValidCode128(text: string): boolean {
  const t = text || ''
  return t.length > 0 && /^[\x20-\x7e]+$/.test(t)
}

/** Devuelve la cadena de módulos ('1' = barra, '0' = espacio) de un Code 128. */
export function code128Modules(text: string): string {
  const data = text || ''
  if (!isValidCode128(data)) {
    throw new Error(`Code 128 no soporta: ${text}`)
  }
  const symbols: number[] = []
  const allDigits = /^\d+$/.test(data)
  if (allDigits && data.length % 2 === 0) {
    // Subconjunto C: pares de dígitos (la mitad de símbolos que el B).
    symbols.push(105)
    for (let i = 0; i < data.length; i += 2) symbols.push(Number(data.slice(i, i + 2)))
  } else {
    // Subconjunto B: cada carácter ASCII imprimible.
    symbols.push(104)
    for (let i = 0; i < data.length; i++) symbols.push(data.charCodeAt(i) - 32)
  }
  let sum = symbols[0]
  for (let i = 1; i < symbols.length; i++) sum += symbols[i] * i
  symbols.push(sum % 103) // dígito de control
  symbols.push(106) // parada
  let out = ''
  for (const s of symbols) {
    const widths = CODE128_PATTERNS[s]
    for (let i = 0; i < widths.length; i++) {
      out += (i % 2 === 0 ? '1' : '0').repeat(Number(widths[i]))
    }
  }
  return out
}

/** Convierte el código Code 128 en barras con coordenadas listas para SVG. */
export function code128Bars(text: string, moduleWidth = 2, height = 60): BarcodeGeometry {
  return modulesToBars(code128Modules(text), moduleWidth, height)
}

/** Ancho en módulos de un Code 128 (sin zonas de silencio). */
export function code128ModuleCount(text: string): number {
  return code128Modules(text).length
}
