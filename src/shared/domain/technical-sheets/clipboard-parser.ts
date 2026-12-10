import type { TechnicalSheetSpecifications } from '../../types/contracts/technical-sheets.contract'

export interface TechnicalSheetClipboardHeaderPatch {
  modelName?: string
  folio?: string
  projectName?: string
  designId?: string
  customerRef?: string
  colorName?: string
  line?: string
  lastCode?: string
  gender?: string
  realizoName?: string
  recibioName?: string
  notes?: string
}

export interface ParsedTechnicalSheetClipboard {
  matchedCount: number
  matchedLabels: string[]
  specsPatch: TechnicalSheetSpecifications
  headerPatch: TechnicalSheetClipboardHeaderPatch
}

type SpecGroup = keyof TechnicalSheetSpecifications

type FieldTarget =
  | {
      kind: 'spec'
      group: SpecGroup
      key: string
      label: string
      verticalBox?: boolean
      verticalBoundary?: boolean
    }
  | {
      kind: 'header'
      headerKey: keyof TechnicalSheetClipboardHeaderPatch
      alsoSpec?: { group: SpecGroup; key: string }
      label: string
      verticalBox?: boolean
      verticalBoundary?: boolean
    }
  | {
      kind: 'ignore'
      label: string
      verticalBoundary?: boolean
    }

interface GridCell {
  col: number
  raw: string
  clean: string
  norm: string
}

/**
 * Normaliza una etiqueta del portapapeles removiendo acentos, puntuación y símbolos.
 */
export function normalizeClipboardLabel(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

/**
 * Limpia espacios múltiples y saltos de línea de un valor copiado desde Excel.
 */
export function cleanClipboardValue(raw: string): string {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/**
 * Parsea texto TSV/portapapeles de Excel en una matriz [fila][columna],
 * manejando comillas desbalanceadas (ej. `Cafe "12`) sin devorar filas posteriores.
 */
export function parseClipboardTsvGrid(rawText: string): string[][] {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!text) return []

  const rows: string[][] = []
  let currentRow: string[] = []
  let i = 0
  const len = text.length

  const findClosingQuote = (startIdx: number): number => {
    let j = startIdx
    while (j < len) {
      if (text[j] === '"') {
        if (j + 1 < len && text[j + 1] === '"') {
          j += 2
          continue
        }
        const nextChar = j + 1 < len ? text[j + 1] : ''
        if (nextChar === '\t' || nextChar === '\n' || nextChar === '') {
          return j
        }
      }
      j += 1
    }
    return -1
  }

  while (i <= len) {
    if (i === len) {
      if (currentRow.length > 0) {
        rows.push(currentRow)
      }
      break
    }

    if (text[i] === '"') {
      const closeIdx = findClosingQuote(i + 1)
      if (closeIdx !== -1) {
        const quoted = text.slice(i + 1, closeIdx).replace(/""/g, '"')
        currentRow.push(quoted)
        i = closeIdx + 1
        if (i < len && text[i] === '\t') {
          i += 1
          continue
        }
        if (i < len && text[i] === '\n') {
          rows.push(currentRow)
          currentRow = []
          i += 1
          continue
        }
        if (i === len) {
          rows.push(currentRow)
          break
        }
      }
    }

    // Celda literal hasta \t o \n (seguro ante comillas sueltas como `Cafe "12`)
    let end = i
    while (end < len && text[end] !== '\t' && text[end] !== '\n') {
      end += 1
    }
    currentRow.push(text.slice(i, end))

    if (end === len) {
      rows.push(currentRow)
      break
    }

    if (text[end] === '\t') {
      i = end + 1
      if (i === len) {
        currentRow.push('')
        rows.push(currentRow)
        break
      }
    } else if (text[end] === '\n') {
      rows.push(currentRow)
      currentRow = []
      i = end + 1
      if (i === len) {
        break
      }
    }
  }

  return rows
}

const FIELD_MAP = new Map<string, FieldTarget>()

function registerTarget(aliases: string[], target: FieldTarget): void {
  for (const alias of aliases) {
    const norm = normalizeClipboardLabel(alias)
    if (norm) {
      FIELD_MAP.set(norm, target)
    }
  }
}

// Límites visuales y secciones de Ficha Técnica / Ficha Muestras (no sobrescriben texto, cortan escaneos)
registerTarget(
  [
    'FOTO',
    'COPIAR REFERENCIA',
    'DISENO DESARROLLO',
    'NOTAS Y REFERENCIAS DE BORDADO',
    'FIRMA Y FECHA POR DEPARTAMENTOS',
    'FIRMAS AUTORIZADA LA MUESTRA',
    'ENTREGA DISENO A CORTE',
    'JEFE DE DISENO',
    'ING COSTOS',
    'GERENCIA',
    'FECHA ENTREGADA A DISENO',
    'PESPUNTE PRELIMINARES',
    'MONTADO AVIOS ACABADO'
  ],
  { kind: 'ignore', label: 'SECCION', verticalBoundary: true }
)

// Grupo: muestras (encabezado de Ficha Técnica Muestras)
registerTarget(['MARCA'], {
  kind: 'spec',
  group: 'muestras',
  key: 'marca',
  label: 'MARCA'
})
registerTarget(['TALLA'], {
  kind: 'spec',
  group: 'muestras',
  key: 'talla',
  label: 'TALLA'
})
registerTarget(['MOLDURA'], {
  kind: 'spec',
  group: 'muestras',
  key: 'moldura',
  label: 'MOLDURA'
})
registerTarget(['CONSTRUCCION'], {
  kind: 'spec',
  group: 'muestras',
  key: 'construccion',
  label: 'CONSTRUCCIÓN'
})
registerTarget(['CORRIDA'], {
  kind: 'spec',
  group: 'muestras',
  key: 'corrida',
  label: 'CORRIDA'
})
registerTarget(['SCALLOP'], {
  kind: 'spec',
  group: 'muestras',
  key: 'scallop',
  label: 'SCALLOP'
})

// Grupo: corte
registerTarget(['CINTILLA', 'CINTA DE REFUERZO'], {
  kind: 'spec',
  group: 'corte',
  key: 'cintilla',
  label: 'CINTILLA'
})
registerTarget(['CARNAZA CHINELA', 'CARNUZA CHINELA'], {
  kind: 'spec',
  group: 'corte',
  key: 'carnuza_chinela',
  label: 'CARNAZA (CHINELA)'
})
registerTarget(['FORRO', 'FORRO INTERIOR', 'CHINELA FORRO'], {
  kind: 'spec',
  group: 'corte',
  key: 'forro',
  label: 'FORRO'
})
registerTarget(['TUBOS FORRO', 'TUBO FORRO', 'FORRO TUBOS', 'FORRO TUBO'], {
  kind: 'spec',
  group: 'corte',
  key: 'forro_tubos',
  label: 'TUBOS FORRO'
})
registerTarget(['FORRO DE TALON', 'FORRO TALON'], {
  kind: 'spec',
  group: 'corte',
  key: 'forro_talon',
  label: 'FORRO DE TALÓN'
})
registerTarget(['APLICACION'], {
  kind: 'spec',
  group: 'corte',
  key: 'aplicacion',
  label: 'APLICACIÓN'
})
registerTarget(['CUBRE CIERRE'], {
  kind: 'spec',
  group: 'corte',
  key: 'cubre_cierre',
  label: 'CUBRE CIERRE'
})
registerTarget(['FORRO CUBRE ESPINAZO'], {
  kind: 'spec',
  group: 'corte',
  key: 'forro_cubre_espinazo',
  label: 'FORRO CUBRE ESPINAZO'
})
registerTarget(['CORBATA'], {
  kind: 'spec',
  group: 'corte',
  key: 'corbata',
  label: 'CORBATA'
})
registerTarget(['FORRO PLANT REMOVIBLE', 'FORRO PLANTILLA REMOVIBLE'], {
  kind: 'spec',
  group: 'corte',
  key: 'forro_plantilla',
  label: 'FORRO PLANT. REMOVIBLE'
})
registerTarget(['RELLENO PLANTA'], {
  kind: 'spec',
  group: 'corte',
  key: 'relleno_planta',
  label: 'RELLENO PLANTA'
})
registerTarget(['FOLEADO TUBO TRASERO LADO EXTERNO', 'FOLEADO TUBO DELANTERO', 'FOLEADO'], {
  kind: 'spec',
  group: 'corte',
  key: 'foleado',
  label: 'FOLEADO'
})
registerTarget(['ENTRETELA C SEG'], {
  kind: 'spec',
  group: 'corte',
  key: 'entretela_c_seg',
  label: 'ENTRETELA °C /Seg'
})
registerTarget(['PIEL CORTE 1', 'PIEL TUBO', 'SINTETICO TUBO'], {
  kind: 'spec',
  group: 'corte',
  key: 'piel_corte_1',
  label: 'PIEL-CORTE 1'
})
registerTarget(
  ['PIEL CORTE 2', 'PIEL CHINELA CALZADOR', 'SINTETICO CHINELA CALZADOR', 'CHINELA CALZADOR'],
  {
    kind: 'spec',
    group: 'corte',
    key: 'piel_corte_2',
    label: 'PIEL-CORTE 2'
  }
)
registerTarget(['PIEL CORTE 3', 'PIEL TALON', 'SINTETICO TALON'], {
  kind: 'spec',
  group: 'corte',
  key: 'piel_corte_3',
  label: 'PIEL-CORTE 3'
})
registerTarget(['PIEL CORTE 4', 'PIEL OREJA', 'SINTETICO OREJA'], {
  kind: 'spec',
  group: 'corte',
  key: 'piel_corte_4',
  label: 'PIEL-CORTE 4'
})
registerTarget(['PIEL FONDO', 'SINTETICO FONDO', 'FONDO'], {
  kind: 'spec',
  group: 'corte',
  key: 'piel_fondo',
  label: 'SINTÉTICO FONDO'
})
registerTarget(['ENTRETELA TUBO', 'ENTRETELA TUBOS CALZADOR', 'ENTRETELA TUBO CALZADOR'], {
  kind: 'spec',
  group: 'corte',
  key: 'entretela_tubo',
  label: 'ENTRETELA TUBO'
})
registerTarget(['ENTRETELA CHINELA'], {
  kind: 'spec',
  group: 'corte',
  key: 'entretela_chinela',
  label: 'ENTRETELA CHINELA'
})
registerTarget(['ENTRETELA TALON'], {
  kind: 'spec',
  group: 'corte',
  key: 'entretela_talon',
  label: 'ENTRETELA TALON'
})
registerTarget(['REBAJADO TUBO'], {
  kind: 'spec',
  group: 'corte',
  key: 'rebajado_tubo',
  label: 'REBAJADO TUBO'
})
registerTarget(['REBAJADO CHINELA'], {
  kind: 'spec',
  group: 'corte',
  key: 'rebajado_chinela',
  label: 'REBAJADO CHINELA'
})
registerTarget(['REBAJADO TALON'], {
  kind: 'spec',
  group: 'corte',
  key: 'rebajado_talon',
  label: 'REBAJADO TALON'
})

// Grupo: bordados
registerTarget(['BORDADO TUBO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'bordado_tubo',
  label: 'BORDADO TUBO'
})
registerTarget(['HILO DE BORDADO TUBO', 'HILO BORDADO TUBO', 'HILOS ARMADO TUBO', 'HILO ARMADO TUBO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_bordado_tubo',
  label: 'HILO DE BORDADO TUBO'
})
registerTarget(
  ['BORDADO CHINELA', 'BORDADO CHINELA CALZADOR ORE', 'BORDADO CHINELA CALZADOR OREJA'],
  {
    kind: 'spec',
    group: 'bordados',
    key: 'bordado_chinela',
    label: 'BORDADO CHINELA'
  }
)
registerTarget(
  ['HILO DE BORDADO CHINELA', 'HILO BORDADO CHINELA', 'HILOS ARMADO CHINELA', 'HILO ARMADO CHINELA'],
  {
    kind: 'spec',
    group: 'bordados',
    key: 'hilo_bordado_chinela',
    label: 'HILO DE BORDADO CHINELA'
  }
)
registerTarget(['BORDADO CALZADOR'], {
  kind: 'spec',
  group: 'bordados',
  key: 'bordado_calzador',
  label: 'BORDADO CALZADOR'
})
registerTarget(['HILO DE BORDADO CALZADOR', 'HILO BORDADO CALZADOR'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_bordado_calzador',
  label: 'HILO DE BORDADO CALZADOR'
})
registerTarget(['BORDADO OREJA'], {
  kind: 'spec',
  group: 'bordados',
  key: 'bordado_oreja',
  label: 'BORDADO OREJA'
})
registerTarget(['HILO DE BORDADO OREJA', 'HILO BORDADO OREJA', 'HILO ARMADO OREJA', 'HILOS ARMADO OREJA'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_bordado_oreja',
  label: 'HILO DE BORDADO OREJA'
})
registerTarget(['BORDADO LOGO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'bordado_logo',
  label: 'BORDADO LOGO'
})
registerTarget(['LASER TUBO', 'LASER'], {
  kind: 'spec',
  group: 'bordados',
  key: 'laser_tubo',
  label: 'LÁSER TUBO'
})
registerTarget(['HILO DE LOGO', 'HILO LOGO', 'HILO DE BORDADO LOGO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_logo',
  label: 'HILO DE LOGO'
})
registerTarget(['HILO DE ARMADO', 'HILO ARMADO', 'HILO FORRO Y BOBINAS'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_armado',
  label: 'HILO DE ARMADO'
})
registerTarget(['HILO DE SOBRECOSTURA', 'HILO SOBRECOSTURA', 'HILO CERRADO TUBOS', 'HILO CERRADO TUBO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'hilo_sobrecostura',
  label: 'HILO DE SOBRECOSTURA'
})
registerTarget(['ARMADO FORRO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'armado_forro',
  label: 'ARMADO FORRO'
})
registerTarget(
  ['ETIQUETA TEXTIL LADO EXT BOTA DERECHA', 'ETIQUETA TEXTIL TUBO DELANTERO', 'ETIQUETA TEXTIL BOTA DERECHA'],
  {
    kind: 'spec',
    group: 'bordados',
    key: 'etiqueta_textil_der',
    label: 'ETIQUETA TEXTIL DER.'
  }
)
registerTarget(['ETIQUETA TEXTIL LADO EXT BOTA IZQUIERDA', 'ETIQUETA TEXTIL BOTA IZQUIERDA'], {
  kind: 'spec',
  group: 'bordados',
  key: 'etiqueta_textil_izq',
  label: 'ETIQUETA TEXTIL IZQ.'
})
registerTarget(['REFUERZO OREJA', 'REFUERZO'], {
  kind: 'spec',
  group: 'bordados',
  key: 'refuerzo',
  label: 'REFUERZO'
})

// Grupo: accesorios
registerTarget(['VIVO', 'SINTETICO VIVO'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'vivo',
  label: 'VIVO'
})
registerTarget(['RIBETE'], { kind: 'spec', group: 'accesorios', key: 'ribete', label: 'RIBETE' })
registerTarget(['ESTOPEROL'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'estoperol',
  label: 'ESTOPEROL'
})
registerTarget(['HERRAJE'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'herraje',
  label: 'HERRAJE'
})
registerTarget(['ACC 1', 'ACC1', 'ACCESORIO 1', 'ADORNO SINTETICO', 'ADORNO PIEL'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'acc_1',
  label: 'ACC 1'
})
registerTarget(['ACC 2', 'ACC2', 'ACCESORIO 2', 'ADORNO CHINELA'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'acc_2',
  label: 'ACC 2'
})
registerTarget(['ACC 3', 'ACC3', 'ACCESORIO 3', 'ADORNO TUBO'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'acc_3',
  label: 'ACC 3'
})
registerTarget(['ACC 4', 'ACC4', 'ACCESORIO 4', 'ADORNO SUELA'], {
  kind: 'spec',
  group: 'accesorios',
  key: 'acc_4',
  label: 'ACC 4'
})

// Grupo: suela_estructura
registerTarget(['PUNTERA', 'PUNTERA DE PLASTICO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'puntera',
  label: 'PUNTERA'
})
registerTarget(['PLANTA'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'planta',
  label: 'PLANTA'
})
registerTarget(['CONTRAFUERTE'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'contrafuerte',
  label: 'CONTRAFUERTE'
})
registerTarget(['CASCO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'casco',
  label: 'CASCO'
})
registerTarget(['SUELA'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'suela',
  label: 'SUELA'
})
registerTarget(['CAMBRELLON'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'cambrellon',
  label: 'CAMBRELLON'
})
registerTarget(['CERCO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'cerco',
  label: 'CERCO'
})
registerTarget(['HERRADURA'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'herradura',
  label: 'HERRADURA'
})
registerTarget(['LANDIS', 'COSTURA', 'COSTURA LANDIS'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'landis',
  label: 'LANDIS'
})
registerTarget(['ESPINAZO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'espinazo',
  label: 'ESPINAZO'
})
registerTarget(['FIRME'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'firme',
  label: 'FIRME'
})
registerTarget(['TACON'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'tacon',
  label: 'TACON'
})
registerTarget(['STEIN', 'STEIN MESA TACON'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'stein',
  label: 'STEIN'
})
registerTarget(['ACABADO', 'ACABADO PISO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'acabado',
  label: 'ACABADO'
})
registerTarget(['CIERRE'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'cierre',
  label: 'CIERRE'
})
registerTarget(['CANTOS', 'ACABADO CANTOS'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'cantos',
  label: 'CANTOS'
})
registerTarget(['RELLENO WELT PLANTA', 'RELLENO WELT'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'relleno_welt',
  label: 'RELLENO WELT'
})
registerTarget(['CUBRE ESPINAZO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'cubre_espinazo',
  label: 'CUBRE ESPINAZO'
})
registerTarget(['PUNTA'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'punta',
  label: 'PUNTA'
})
registerTarget(['MESA CERCO'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'mesa_cerco',
  label: 'MESA CERCO'
})
registerTarget(['MESA TACON'], {
  kind: 'spec',
  group: 'suela_estructura',
  key: 'mesa_tacon',
  label: 'MESA TACÓN'
})

// Grupo: empaque
registerTarget(['COLGANTE', 'ETIQUETA', 'ETIQUETA COLGANTE'], {
  kind: 'spec',
  group: 'empaque',
  key: 'colgante',
  label: 'COLGANTE'
})
registerTarget(['PLANTILLA', 'PLANTILLA REMOVIBLE'], {
  kind: 'spec',
  group: 'empaque',
  key: 'plantilla',
  label: 'PLANTILLA'
})
registerTarget(['TRANSFER'], {
  kind: 'spec',
  group: 'empaque',
  key: 'transfer',
  label: 'TRANSFER'
})
registerTarget(['SERIGRAFIA PLANTILLA PIEL'], {
  kind: 'spec',
  group: 'empaque',
  key: 'transfer',
  label: 'SERIGRAFÍA PLANTILLA PIEL',
  verticalBox: true,
  verticalBoundary: true
})
registerTarget(['CAJA'], {
  kind: 'spec',
  group: 'empaque',
  key: 'caja',
  label: 'CAJA'
})
registerTarget(['SERIGRAFIA', 'PICTOGRAMA'], {
  kind: 'spec',
  group: 'empaque',
  key: 'serigrafia',
  label: 'SERÍGRAFÍA'
})
registerTarget(['SERIGRAFIA TUBO'], {
  kind: 'spec',
  group: 'empaque',
  key: 'serigrafia',
  label: 'SERIGRAFÍA TUBO',
  verticalBox: true,
  verticalBoundary: true
})
registerTarget(['BOLSA', 'BOLSA PARA ENCAJILLAR'], {
  kind: 'spec',
  group: 'empaque',
  key: 'bolsa',
  label: 'BOLSA'
})
registerTarget(['SOPORTE', 'SOPORTE TUBO'], {
  kind: 'spec',
  group: 'empaque',
  key: 'soporte',
  label: 'SOPORTE'
})
registerTarget(['ASADERA'], {
  kind: 'spec',
  group: 'empaque',
  key: 'asadera',
  label: 'ASADERA'
})
registerTarget(['PAPEL RELLENO', 'PAPEL DE RELLENO'], {
  kind: 'spec',
  group: 'empaque',
  key: 'papel_relleno',
  label: 'PAPEL RELLENO'
})
registerTarget(['RELLENO CHINELA'], {
  kind: 'spec',
  group: 'empaque',
  key: 'relleno_chinela',
  label: 'RELLENO CHINELA'
})
registerTarget(['SEPARADOR CAJA'], {
  kind: 'spec',
  group: 'empaque',
  key: 'separador_caja',
  label: 'SEPARADOR CAJA'
})
registerTarget(['PAPEL PARA ENVOLVER', 'PAPEL ENVOLVER'], {
  kind: 'spec',
  group: 'empaque',
  key: 'papel_envolver',
  label: 'PAPEL PARA ENVOLVER'
})
registerTarget(['ADICIONALES'], {
  kind: 'spec',
  group: 'empaque',
  key: 'adicionales',
  label: 'ADICIONALES'
})

// Grupo: otros + encabezado
registerTarget(['COLOR NOMBRE', 'COLOR'], {
  kind: 'header',
  headerKey: 'colorName',
  label: 'COLOR/NOMBRE'
})
registerTarget(['GRABADO DE SUELA', 'GRABADO SUELA'], {
  kind: 'spec',
  group: 'otros',
  key: 'grabado_suela',
  label: 'GRABADO DE SUELA',
  verticalBox: true,
  verticalBoundary: true
})
registerTarget(['TROQUEL SUELA'], {
  kind: 'spec',
  group: 'otros',
  key: 'grabado_suela',
  label: 'TROQUEL SUELA'
})
registerTarget(['SERIGRAFIA TUBO DELANTERO', 'OTRO'], {
  kind: 'spec',
  group: 'otros',
  key: 'serigrafia_tubo_delantero',
  label: 'SERIGRAFÍA TUBO DELANTERO',
  verticalBox: true,
  verticalBoundary: true
})
registerTarget(['COMENTARIOS', 'COMENTARIO', 'OBSERVACIONES', 'NOTAS'], {
  kind: 'header',
  headerKey: 'notes',
  alsoSpec: { group: 'otros', key: 'notas' },
  label: 'COMENTARIOS',
  verticalBox: true,
  verticalBoundary: true
})

// Encabezados opcionales si vienen en el portapapeles
registerTarget(['MODELO', 'MODELO ID', 'ESTILO MUESTRA'], {
  kind: 'header',
  headerKey: 'modelName',
  label: 'MODELO'
})
registerTarget(['FOLIO'], {
  kind: 'header',
  headerKey: 'folio',
  label: 'FOLIO'
})
registerTarget(['PROYECTO', 'PROYECTO COLECCION', 'COLECCION'], {
  kind: 'header',
  headerKey: 'projectName',
  label: 'PROYECTO / COLECCIÓN'
})
registerTarget(['ESTILO SISTEMA', 'ID DISENO', 'ID DE DISENO'], {
  kind: 'header',
  headerKey: 'designId',
  label: 'ID DISEÑO'
})
registerTarget(['REF CLIENTE', 'CLIENTE REFERENCIA', 'REFERENCIA CLIENTE'], {
  kind: 'header',
  headerKey: 'customerRef',
  label: 'REF. CLIENTE'
})
registerTarget(['LINEA'], {
  kind: 'header',
  headerKey: 'line',
  label: 'LÍNEA'
})
registerTarget(['HORMA'], {
  kind: 'header',
  headerKey: 'lastCode',
  label: 'HORMA'
})
registerTarget(['GENERO'], {
  kind: 'header',
  headerKey: 'gender',
  label: 'GÉNERO'
})
registerTarget(['REALIZO', 'ELABORO'], {
  kind: 'header',
  headerKey: 'realizoName',
  label: 'REALIZÓ'
})
registerTarget(['RECIBIO'], {
  kind: 'header',
  headerKey: 'recibioName',
  label: 'RECIBIÓ'
})

function resolveFieldTarget(normLabel: string): FieldTarget | undefined {
  if (!normLabel) return undefined
  const exact = FIELD_MAP.get(normLabel)
  if (exact) return exact

  // Fallback por prefijos de material (PIEL, SINTETICO, TEXTIL, GAMUZA, CHAROL, LONA, MALLA, CORTE)
  const matMatch = normLabel.match(
    /^(?:PIEL|SINTETICO|TEXTIL|GAMUZA|CHAROL|LONA|MALLA|CORTE)\s+(.+)$/
  )
  if (matMatch) {
    const rest = matMatch[1]
    if (/^CHINELA\b/.test(rest)) {
      return { kind: 'spec', group: 'corte', key: 'piel_corte_2', label: 'PIEL-CORTE 2' }
    }
    if (/^TUBOS?\b/.test(rest)) {
      return { kind: 'spec', group: 'corte', key: 'piel_corte_1', label: 'PIEL-CORTE 1' }
    }
    if (/^TALON\b/.test(rest)) {
      return { kind: 'spec', group: 'corte', key: 'piel_corte_3', label: 'PIEL-CORTE 3' }
    }
    if (/^OREJAS?\b/.test(rest)) {
      return { kind: 'spec', group: 'corte', key: 'piel_corte_4', label: 'PIEL-CORTE 4' }
    }
    if (/^FONDO\b/.test(rest)) {
      return { kind: 'spec', group: 'corte', key: 'piel_fondo', label: 'SINTÉTICO FONDO' }
    }
    if (/^VIVO\b/.test(rest)) {
      return { kind: 'spec', group: 'accesorios', key: 'vivo', label: 'VIVO' }
    }
  }

  if (/^ADORNO\s+(?:PIEL|SINTETICO|TEXTIL|METAL)/.test(normLabel)) {
    return { kind: 'spec', group: 'accesorios', key: 'acc_1', label: 'ACC 1' }
  }
  if (/^FOLEADO\b/.test(normLabel)) {
    return { kind: 'spec', group: 'corte', key: 'foleado', label: 'FOLEADO' }
  }
  if (/^ETIQUETA TEXTIL\b.*IZQ/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'etiqueta_textil_izq', label: 'ETIQUETA TEXTIL IZQ.' }
  }
  if (/^ETIQUETA TEXTIL\b/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'etiqueta_textil_der', label: 'ETIQUETA TEXTIL DER.' }
  }
  if (/^BORDADO CHINELA\b/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'bordado_chinela', label: 'BORDADO CHINELA' }
  }
  if (/^BORDADO TUBO\b/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'bordado_tubo', label: 'BORDADO TUBO' }
  }
  if (/^LASER\b/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'laser_tubo', label: 'LÁSER TUBO' }
  }
  if (/^REFUERZO\b/.test(normLabel)) {
    return { kind: 'spec', group: 'bordados', key: 'refuerzo', label: 'REFUERZO' }
  }
  if (/^ENTRETELA TUBOS?\b/.test(normLabel)) {
    return { kind: 'spec', group: 'corte', key: 'entretela_tubo', label: 'ENTRETELA TUBO' }
  }

  return undefined
}

/**
 * Extrae especificaciones y encabezados desde texto de portapapeles (Excel TSV o pares `CAMPO: Valor`).
 */
export function parseTechnicalSheetClipboard(rawText: string): ParsedTechnicalSheetClipboard {
  const grid = parseClipboardTsvGrid(rawText)
  const specsPatch: TechnicalSheetSpecifications = {}
  const headerPatch: TechnicalSheetClipboardHeaderPatch = {}
  const matchedLabelsSet = new Set<string>()
  const assignedKeys = new Set<string>()
  const consumedCells = new Set<string>()

  const cellKey = (r: number, col: number) => `${r}:${col}`

  const rowCellsByRow: GridCell[][] = grid.map((row) => {
    const cells: GridCell[] = []
    for (let c = 0; c < row.length; c++) {
      const raw = row[c]
      const clean = cleanClipboardValue(raw)
      if (!clean) continue
      cells.push({
        col: c,
        raw,
        clean,
        norm: normalizeClipboardLabel(clean)
      })
    }
    return cells
  })

  const isNaValue = (v: string) => /^n\/?a$/i.test(v.trim())

  const assignTargetValue = (target: FieldTarget, rawValue: string) => {
    if (target.kind === 'ignore') return
    const val = cleanClipboardValue(rawValue)
    if (!val) return

    if (target.kind === 'spec') {
      const groupObj = (specsPatch[target.group] || {}) as Record<string, string>
      const existing = groupObj[target.key]
      if (existing && !isNaValue(existing) && isNaValue(val)) {
        return
      }
      groupObj[target.key] = val
      specsPatch[target.group] = groupObj as any
      assignedKeys.add(`spec:${target.group}.${target.key}`)
      matchedLabelsSet.add(target.label)
      return
    }

    const existingHeader = headerPatch[target.headerKey]
    if (existingHeader && !isNaValue(existingHeader) && isNaValue(val)) {
      return
    }
    headerPatch[target.headerKey] = val
    assignedKeys.add(`header:${target.headerKey}`)
    if (target.alsoSpec) {
      const groupObj = (specsPatch[target.alsoSpec.group] || {}) as Record<string, string>
      groupObj[target.alsoSpec.key] = val
      specsPatch[target.alsoSpec.group] = groupObj as any
    }
    matchedLabelsSet.add(target.label)
  }

  const assignCorteDetail = (key: string, label: string, proveedor: string, comentarios: string) => {
    if (!proveedor && !comentarios) return
    const details = specsPatch.corte_detalle || {}
    details[key] = {
      ...(details[key] || {}),
      ...(proveedor ? { proveedor } : {}),
      ...(comentarios ? { comentarios } : {})
    }
    specsPatch.corte_detalle = details
    assignedKeys.add(`corte_detalle:${key}`)
    matchedLabelsSet.add(label)
  }

  const isTableHeaderRow = (cells: GridCell[]): boolean => {
    const hasComp = cells.some((c) => c.norm === 'COMPONENTE')
    const hasDesc = cells.some((c) => c.norm === 'DESCRIPCION')
    return hasComp && hasDesc
  }

  // Paso 0: Tablas departamentales de Ficha Técnica Muestras (`Componente | Descripción [| Proveedor | Comentarios]`)
  for (let r = 0; r < rowCellsByRow.length; r++) {
    const headerCells = rowCellsByRow[r]
    if (!isTableHeaderRow(headerCells)) continue

    for (const hc of headerCells) {
      consumedCells.add(cellKey(r, hc.col))
    }

    const compCells = headerCells.filter((c) => c.norm === 'COMPONENTE')
    const descCells = headerCells.filter((c) => c.norm === 'DESCRIPCION')
    const compCol = compCells[0].col
    const descCol = descCells.find((c) => c.col > compCol)?.col
    if (descCol == null) continue

    const compCol2 = compCells[1]?.col
    const descCol2 = compCol2 != null ? descCells.find((c) => c.col > compCol2)?.col : undefined
    const leftLimitCol = compCol2 != null ? compCol2 : Infinity

    const provCol = headerCells.find(
      (c) => c.norm === 'PROVEEDOR' && c.col > descCol && c.col < leftLimitCol
    )?.col
    const commCol = headerCells.find(
      (c) => c.norm === 'COMENTARIOS' && c.col > descCol && c.col < leftLimitCol
    )?.col

    for (let r2 = r + 1; r2 < rowCellsByRow.length; r2++) {
      const subCells = rowCellsByRow[r2]
      if (subCells.length === 0) continue
      if (isTableHeaderRow(subCells)) break

      const hitsSectionBoundary = subCells.some((c) => {
        const t = resolveFieldTarget(c.norm)
        return t?.kind === 'ignore' && t.verticalBoundary
      })
      if (hitsSectionBoundary) break

      // Bloque izquierdo
      consumedCells.add(cellKey(r2, compCol))
      consumedCells.add(cellKey(r2, descCol))
      if (provCol != null) consumedCells.add(cellKey(r2, provCol))
      if (commCol != null) consumedCells.add(cellKey(r2, commCol))

      const compVal = cleanClipboardValue(grid[r2]?.[compCol] || '')
      const descVal = cleanClipboardValue(grid[r2]?.[descCol] || '')
      const provVal = provCol != null ? cleanClipboardValue(grid[r2]?.[provCol] || '') : ''
      const commVal = commCol != null ? cleanClipboardValue(grid[r2]?.[commCol] || '') : ''

      if (compVal) {
        const target = resolveFieldTarget(normalizeClipboardLabel(compVal))
        if (target && target.kind !== 'ignore') {
          if (descVal) assignTargetValue(target, descVal)
          if ((provVal || commVal) && target.kind === 'spec') {
            assignCorteDetail(target.key, target.label, provVal, commVal)
          }
        }
      }

      // Bloque derecho (cuando hay segunda tabla paralela en la misma fila)
      if (compCol2 != null && descCol2 != null) {
        consumedCells.add(cellKey(r2, compCol2))
        consumedCells.add(cellKey(r2, descCol2))

        const compVal2 = cleanClipboardValue(grid[r2]?.[compCol2] || '')
        const descVal2 = cleanClipboardValue(grid[r2]?.[descCol2] || '')
        if (compVal2 && descVal2) {
          const target2 = resolveFieldTarget(normalizeClipboardLabel(compVal2))
          if (target2 && target2.kind !== 'ignore') {
            assignTargetValue(target2, descVal2)
          }
        }
      }
    }
  }

  // Paso 1: Cajas verticales (ej. FOTO, GRABADO DE SUELA, COMENTARIOS)
  for (let r = 0; r < rowCellsByRow.length; r++) {
    const cells = rowCellsByRow[r]
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx]
      if (consumedCells.has(cellKey(r, cell.col))) continue
      const target = resolveFieldTarget(cell.norm)
      if (!target || !target.verticalBoundary) continue

      consumedCells.add(cellKey(r, cell.col))
      if (target.kind === 'ignore' || !target.verticalBox) continue

      // Revisar si tiene un valor inmediato a la derecha en la misma fila
      const next = cells[idx + 1]
      if (
        next &&
        !consumedCells.has(cellKey(r, next.col)) &&
        next.col - cell.col <= 6 &&
        !resolveFieldTarget(next.norm)
      ) {
        consumedCells.add(cellKey(r, next.col))
        assignTargetValue(target, next.clean)
        continue
      }

      // Escanear filas inferiores dentro de la columna de la caja lateral
      // (acotado a la siguiente celda de la misma fila para no mezclar cajas contiguas)
      const nextInRowCell = cells[idx + 1]
      const minCol = Math.max(0, cell.col - 1)
      const maxCol =
        nextInRowCell && nextInRowCell.col > cell.col
          ? Math.min(cell.col + 5, nextInRowCell.col - 1)
          : cell.col + 5
      const collectedLines: string[] = []

      for (let r2 = r + 1; r2 < rowCellsByRow.length; r2++) {
        const subCells = rowCellsByRow[r2]
        const candidates = subCells.filter(
          (sc) => sc.col >= minCol && sc.col <= maxCol && !consumedCells.has(cellKey(r2, sc.col))
        )
        if (candidates.length === 0) continue

        let hitBoundary = false
        for (const cand of candidates) {
          const candTarget = resolveFieldTarget(cand.norm)
          if (candTarget?.verticalBoundary) {
            hitBoundary = true
            break
          }
          if (candTarget && cell.col < 15) {
            // Si una etiqueta reconocida en columna izquierda tiene su propio valor en esa fila, detener escaneo
            const nextInRow = subCells.find((sc) => sc.col > cand.col && sc.col - cand.col <= 6)
            if (nextInRow) {
              hitBoundary = true
              break
            }
          }
        }
        if (hitBoundary) break

        for (const cand of candidates) {
          consumedCells.add(cellKey(r2, cand.col))
          collectedLines.push(cand.clean)
        }
      }

      if (collectedLines.length > 0) {
        assignTargetValue(target, collectedLines.join(' · '))
      }
    }
  }

  // Paso 2: Extracción horizontal por fila y pares `CAMPO: Valor`
  for (let r = 0; r < rowCellsByRow.length; r++) {
    const rawRowHasTabs = (grid[r]?.length || 0) > 1
    const unconsumed = rowCellsByRow[r].filter((c) => !consumedCells.has(cellKey(r, c.col)))
    if (unconsumed.length === 0) continue

    for (let i = 0; i < unconsumed.length; i++) {
      const curr = unconsumed[i]
      if (consumedCells.has(cellKey(r, curr.col))) continue

      // Caso A: Línea única sin tabuladores en formato `ETIQUETA: Valor`
      if (!rawRowHasTabs && unconsumed.length === 1 && curr.clean.includes(':')) {
        const colonIdx = curr.clean.indexOf(':')
        const prefix = curr.clean.slice(0, colonIdx)
        const suffix = curr.clean.slice(colonIdx + 1)
        const colonTarget = resolveFieldTarget(normalizeClipboardLabel(prefix))
        if (colonTarget && colonTarget.kind !== 'ignore' && cleanClipboardValue(suffix)) {
          consumedCells.add(cellKey(r, curr.col))
          assignTargetValue(colonTarget, suffix)
          continue
        }
      }

      // Caso B: Celda coincide con etiqueta de campo conocida
      const target = resolveFieldTarget(curr.norm)
      if (!target || target.kind === 'ignore') continue

      const next = unconsumed[i + 1]
      if (!next) continue

      const nextTarget = resolveFieldTarget(next.norm)
      let treatNextAsLabel = false
      if (nextTarget) {
        if (nextTarget.verticalBoundary) {
          treatNextAsLabel = true
        } else if (next.col - curr.col >= 7) {
          // Saltó la columna vacía de valor hasta la siguiente columna de etiquetas en Excel
          treatNextAsLabel = true
        } else {
          const afterNext = unconsumed[i + 2]
          if (afterNext && !resolveFieldTarget(afterNext.norm) && afterNext.col - next.col <= 6) {
            treatNextAsLabel = true
          }
        }
      }

      if (treatNextAsLabel) {
        continue
      }

      consumedCells.add(cellKey(r, curr.col))
      consumedCells.add(cellKey(r, next.col))
      assignTargetValue(target, next.clean)
      i += 1
    }
  }

  return {
    matchedCount: assignedKeys.size,
    matchedLabels: Array.from(matchedLabelsSet),
    specsPatch,
    headerPatch
  }
}
