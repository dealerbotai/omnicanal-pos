import type { TechnicalSheetSpecifications } from '../../types/contracts/technical-sheets.contract'

/**
 * Plantilla por bloques de la "Ficha Técnica Muestras" (formato Excel `templateficha.xlsx`).
 * Es la única fuente de verdad para: captura en pantalla, copiado al portapapeles e importación.
 * Dominio puro: sin Electron, SQL ni DOM.
 */

/** Referencia a un dato: `spec:grupo.clave` (dentro de specifications) o `sheet:campo` (nivel ficha). */
export interface TemplateRow {
  label: string
  ref: string
  /** Si es `true`, la fila admite Proveedor y Comentarios (`corte_detalle`). */
  detail?: boolean
}

export interface TemplateSheetData {
  modelName: string
  designId: string
  gender: string
  lastCode: string
  colorName: string
  notes: string
  specs: TechnicalSheetSpecifications
}

export const TEMPLATE_HEADER_ROWS: TemplateRow[] = [
  { label: 'ESTILO SISTEMA', ref: 'sheet:designId' },
  { label: 'ESTILO MUESTRA', ref: 'sheet:modelName' },
  { label: 'MARCA', ref: 'spec:muestras.marca' },
  { label: 'TALLA', ref: 'spec:muestras.talla' },
  { label: 'GENERO', ref: 'sheet:gender' },
  { label: 'HORMA', ref: 'sheet:lastCode' },
  { label: 'MOLDURA', ref: 'spec:muestras.moldura' },
  { label: 'CONSTRUCCIÓN', ref: 'spec:muestras.construccion' },
  { label: 'CORRIDA', ref: 'spec:muestras.corrida' },
  { label: 'SCALLOP', ref: 'spec:muestras.scallop' },
  { label: 'TACÓN', ref: 'spec:suela_estructura.tacon' }
]

export const TEMPLATE_CORTE_ROWS: TemplateRow[] = [
  { label: 'SINTETICO CHINELA/ CALZADOR', ref: 'spec:corte.piel_corte_2', detail: true },
  { label: 'SINTETICO TUBO', ref: 'spec:corte.piel_corte_1', detail: true },
  { label: 'SINTETICO FONDO', ref: 'spec:corte.piel_fondo', detail: true },
  { label: 'APLICACIÓN', ref: 'spec:corte.aplicacion', detail: true },
  { label: 'CIERRE', ref: 'spec:suela_estructura.cierre', detail: true },
  { label: 'SINTETICO VIVO', ref: 'spec:accesorios.vivo', detail: true },
  { label: 'CHINELA FORRO', ref: 'spec:corte.forro', detail: true },
  { label: 'TUBOS FORRO', ref: 'spec:corte.forro_tubos', detail: true },
  { label: 'CUBRE CIERRE', ref: 'spec:corte.cubre_cierre', detail: true },
  { label: 'FORRO CUBRE ESPINAZO', ref: 'spec:corte.forro_cubre_espinazo', detail: true },
  { label: 'CORBATA', ref: 'spec:corte.corbata', detail: true },
  { label: 'ENTRETELA TUBOS /CALZADOR', ref: 'spec:corte.entretela_tubo', detail: true },
  { label: 'CONTRAFUERTE', ref: 'spec:suela_estructura.contrafuerte', detail: true },
  { label: 'FORRO PLANT REMOVIBLE', ref: 'spec:corte.forro_plantilla', detail: true },
  { label: 'RELLENO PLANTA', ref: 'spec:corte.relleno_planta', detail: true }
]

export const TEMPLATE_PESPUNTE_ROWS: TemplateRow[] = [
  { label: 'HILOS ARMADO CHINELA', ref: 'spec:bordados.hilo_bordado_chinela' },
  { label: 'HILOS ARMADO TUBO', ref: 'spec:bordados.hilo_bordado_tubo' },
  { label: 'HILO ARMADO OREJA', ref: 'spec:bordados.hilo_bordado_oreja' },
  { label: 'HILO CERRADO TUBOS', ref: 'spec:bordados.hilo_sobrecostura' },
  { label: 'HILO FORRO Y BOBINAS', ref: 'spec:bordados.hilo_armado' },
  { label: 'ARMADO FORRO', ref: 'spec:bordados.armado_forro' },
  { label: 'ETIQUETA TEXTIL LADO EXT BOTA DERECHA', ref: 'spec:bordados.etiqueta_textil_der' },
  { label: 'ETIQUETA TEXTIL LADO EXT BOTA IZQUIERDA', ref: 'spec:bordados.etiqueta_textil_izq' },
  { label: 'REFUERZO OREJA', ref: 'spec:bordados.refuerzo' },
  { label: 'RIBETE', ref: 'spec:accesorios.ribete' },
  { label: 'FOLEADO TUBO TRASERO LADO EXTERNO', ref: 'spec:corte.foleado' }
]

export const TEMPLATE_BORDADO_ROWS: TemplateRow[] = [
  { label: 'BORDADO TUBO', ref: 'spec:bordados.bordado_tubo' },
  { label: 'LASER TUBO', ref: 'spec:bordados.laser_tubo' },
  { label: 'BORDADO CHINELA/CALZADOR/ORE', ref: 'spec:bordados.bordado_chinela' },
  { label: 'BORDADO CALZADOR', ref: 'spec:bordados.bordado_calzador' },
  { label: 'BORDADO OREJA', ref: 'spec:bordados.bordado_oreja' },
  { label: 'BORDADO LOGO', ref: 'spec:bordados.bordado_logo' },
  { label: 'HILO BORDADO CALZADOR', ref: 'spec:bordados.hilo_bordado_calzador' },
  { label: 'HILO DE LOGO', ref: 'spec:bordados.hilo_logo' }
]

export const TEMPLATE_MONTADO_ROWS: TemplateRow[] = [
  { label: 'PUNTERA DE PLASTICO', ref: 'spec:suela_estructura.puntera' },
  { label: 'CASCO', ref: 'spec:suela_estructura.casco' },
  { label: 'PLANTA', ref: 'spec:suela_estructura.planta' },
  { label: 'SUELA', ref: 'spec:suela_estructura.suela' },
  { label: 'TROQUEL SUELA', ref: 'spec:otros.grabado_suela' },
  { label: 'RELLENO WELT(PLANTA)', ref: 'spec:suela_estructura.relleno_welt' },
  { label: 'CERCO', ref: 'spec:suela_estructura.cerco' },
  { label: 'ESPINAZO', ref: 'spec:suela_estructura.espinazo' },
  { label: 'CUBRE ESPINAZO', ref: 'spec:suela_estructura.cubre_espinazo' },
  { label: 'FIRME', ref: 'spec:suela_estructura.firme' },
  { label: 'PUNTA', ref: 'spec:suela_estructura.punta' },
  { label: 'ACABADO CANTOS', ref: 'spec:suela_estructura.cantos' },
  { label: 'ACABADO PISO', ref: 'spec:suela_estructura.acabado' },
  { label: 'STEIN MESA TACON', ref: 'spec:suela_estructura.stein' },
  { label: 'MESA CERCO', ref: 'spec:suela_estructura.mesa_cerco' },
  { label: 'MESA TACÓN', ref: 'spec:suela_estructura.mesa_tacon' },
  { label: 'CAMBRELLON', ref: 'spec:suela_estructura.cambrellon' },
  { label: 'HERRADURA', ref: 'spec:suela_estructura.herradura' },
  { label: 'COSTURA', ref: 'spec:suela_estructura.landis' }
]

export const TEMPLATE_ADORNO_ROWS: TemplateRow[] = [
  { label: 'ADORNO SINTETICO', ref: 'spec:accesorios.acc_1' },
  { label: 'SOPORTE TUBO', ref: 'spec:empaque.soporte' },
  { label: 'RELLENO CHINELA', ref: 'spec:empaque.relleno_chinela' },
  { label: 'BOLSA PARA ENCAJILLAR', ref: 'spec:empaque.bolsa' },
  { label: 'SEPARADOR CAJA', ref: 'spec:empaque.separador_caja' },
  { label: 'CAJA', ref: 'spec:empaque.caja' },
  { label: 'PLANTILLA REMOVIBLE', ref: 'spec:empaque.plantilla' },
  { label: 'ETIQUETA', ref: 'spec:empaque.colgante' },
  { label: 'PAPEL PARA ENVOLVER', ref: 'spec:empaque.papel_envolver' },
  { label: 'ADICIONALES', ref: 'spec:empaque.adicionales' },
  { label: 'ADORNO CHINELA', ref: 'spec:accesorios.acc_2' },
  { label: 'ADORNO TUBO', ref: 'spec:accesorios.acc_3' },
  { label: 'ADORNO SUELA', ref: 'spec:accesorios.acc_4' },
  { label: 'ESTOPEROL', ref: 'spec:accesorios.estoperol' },
  { label: 'HERRAJE', ref: 'spec:accesorios.herraje' },
  { label: 'ASADERA', ref: 'spec:empaque.asadera' }
]

export const TEMPLATE_NOTES_ROWS: TemplateRow[] = [
  { label: 'SERIGRAFIA TUBO DELANTERO', ref: 'spec:otros.serigrafia_tubo_delantero' },
  { label: 'SERIGRAFIA TUBO', ref: 'spec:empaque.serigrafia' },
  { label: 'SERIGRAFIA PLANTILLA PIEL', ref: 'spec:empaque.transfer' }
]

/** Campos que no están en la plantilla Excel pero sí en el sistema (se conservan en un bloque aparte). */
export const TEMPLATE_EXTRA_ROWS: TemplateRow[] = [
  { label: 'COLOR/NOMBRE', ref: 'sheet:colorName' },
  { label: 'CINTILLA', ref: 'spec:corte.cintilla' },
  { label: 'CARNAZA (CHINELA)', ref: 'spec:corte.carnuza_chinela' },
  { label: 'FORRO DE TALON', ref: 'spec:corte.forro_talon' },
  { label: 'PIEL-CORTE 3', ref: 'spec:corte.piel_corte_3' },
  { label: 'PIEL-CORTE 4', ref: 'spec:corte.piel_corte_4' },
  { label: 'ENTRETELA CHINELA', ref: 'spec:corte.entretela_chinela' },
  { label: 'ENTRETELA TALON', ref: 'spec:corte.entretela_talon' },
  { label: 'ENTRETELA °C /Seg', ref: 'spec:corte.entretela_c_seg' },
  { label: 'REBAJADO TUBO', ref: 'spec:corte.rebajado_tubo' },
  { label: 'REBAJADO CHINELA', ref: 'spec:corte.rebajado_chinela' },
  { label: 'REBAJADO TALON', ref: 'spec:corte.rebajado_talon' },
  { label: 'PAPEL RELLENO', ref: 'spec:empaque.papel_relleno' },
  { label: 'COMENTARIOS', ref: 'sheet:notes' }
]

/** Lee el valor de una referencia de plantilla. */
export function getTemplateValue(data: TemplateSheetData, ref: string): string {
  if (ref.startsWith('sheet:')) {
    const field = ref.slice(6) as keyof TemplateSheetData
    const value = data[field]
    return typeof value === 'string' ? value : ''
  }
  const [group, key] = ref.slice(5).split('.')
  const groupObj = (data.specs as Record<string, unknown>)[group] as Record<string, unknown> | undefined
  const raw = groupObj?.[key]
  return typeof raw === 'string' ? raw : ''
}

/** Clave de `corte_detalle` asociada a una fila (la clave del campo dentro de su grupo). */
export function templateDetailKey(ref: string): string {
  return ref.slice(5).split('.')[1] || ''
}

function cleanCell(value: string): string {
  return String(value ?? '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim()
}

/**
 * Genera el texto TSV (pegable en Excel y re-importable por `parseTechnicalSheetClipboard`)
 * con la misma distribución por bloques de `templateficha.xlsx`.
 */
export function buildTemplateClipboardText(data: TemplateSheetData): string {
  const width = 7
  const rows: string[][] = []
  const pushRow = (cells: Record<number, string>): void => {
    const row = Array.from({ length: width }, () => '')
    for (const [idx, val] of Object.entries(cells)) row[Number(idx)] = cleanCell(val)
    rows.push(row)
  }
  const blank = (): void => pushRow({})

  for (const row of TEMPLATE_HEADER_ROWS) {
    pushRow({ 4: `${row.label} :`, 5: getTemplateValue(data, row.ref) })
  }
  blank()

  pushRow({ 1: 'CORTE', 2: 'Componente', 3: 'Descripción', 4: 'Proveedor', 5: 'Comentarios' })
  for (const row of TEMPLATE_CORTE_ROWS) {
    const detail = data.specs.corte_detalle?.[templateDetailKey(row.ref)]
    pushRow({
      2: row.label,
      3: getTemplateValue(data, row.ref),
      4: detail?.proveedor || '',
      5: detail?.comentarios || ''
    })
  }
  blank()

  const pushPair = (
    title: string,
    rightTitle: string,
    left: TemplateRow[],
    right: TemplateRow[]
  ): void => {
    pushRow({ 1: title, 2: 'Componente', 3: 'Descripción', 4: rightTitle, 5: 'Componente', 6: 'Descripción' })
    const total = Math.max(left.length, right.length)
    for (let i = 0; i < total; i++) {
      const l = left[i]
      const r = right[i]
      pushRow({
        2: l?.label || '',
        3: l ? getTemplateValue(data, l.ref) : '',
        5: r?.label || '',
        6: r ? getTemplateValue(data, r.ref) : ''
      })
    }
  }

  pushPair('PESPUNTE & PRELIMINARES', 'BORDADO', TEMPLATE_PESPUNTE_ROWS, TEMPLATE_BORDADO_ROWS)
  blank()
  pushPair('MONTADO, AVÍOS & ACABADO', 'ADORNO', TEMPLATE_MONTADO_ROWS, TEMPLATE_ADORNO_ROWS)
  blank()

  pushRow({ 1: 'NOTAS Y REFERENCIAS DE BORDADO' })
  pushRow({
    1: TEMPLATE_NOTES_ROWS[0].label,
    3: TEMPLATE_NOTES_ROWS[1].label,
    5: TEMPLATE_NOTES_ROWS[2].label
  })
  pushRow({
    1: getTemplateValue(data, TEMPLATE_NOTES_ROWS[0].ref),
    3: getTemplateValue(data, TEMPLATE_NOTES_ROWS[1].ref),
    5: getTemplateValue(data, TEMPLATE_NOTES_ROWS[2].ref)
  })
  blank()
  pushRow({ 1: 'FIRMA Y FECHA POR DEPARTAMENTOS' })

  for (const row of TEMPLATE_EXTRA_ROWS) {
    const value = getTemplateValue(data, row.ref)
    if (value.trim()) pushRow({ 2: row.label, 3: value })
  }

  return rows.map((r) => r.join('\t')).join('\n')
}

/** Convierte las filas de una hoja de Excel (matriz) al TSV que entiende el parser del portapapeles. */
export function workbookRowsToClipboardText(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return rows
    .map((row) =>
      row
        .map((cell) => (cell == null ? '' : String(cell).replace(/[\t\r\n]+/g, ' ')))
        .join('\t')
    )
    .join('\n')
}

/** Combina un parche de especificaciones sobre una base sin borrar lo que el parche no menciona. */
export function mergeSpecsPatch(
  base: TechnicalSheetSpecifications,
  patch: TechnicalSheetSpecifications
): TechnicalSheetSpecifications {
  const next: Record<string, unknown> = { ...base }
  for (const [group, value] of Object.entries(patch)) {
    if (!value || typeof value !== 'object') continue
    if (group === 'corte_detalle') {
      const merged: Record<string, Record<string, string>> = {
        ...((base.corte_detalle as Record<string, Record<string, string>>) || {})
      }
      for (const [key, detail] of Object.entries(value as Record<string, Record<string, string>>)) {
        merged[key] = { ...(merged[key] || {}), ...detail }
      }
      next.corte_detalle = merged
      continue
    }
    next[group] = { ...((base as Record<string, object>)[group] || {}), ...value }
  }
  return next as TechnicalSheetSpecifications
}
