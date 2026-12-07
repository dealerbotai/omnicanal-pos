import type { TechnicalSheetSpecifications } from '../../types/contracts/technical-sheets.contract'

export const TECHNICAL_SHEET_STAGES = [
  'Diseño',
  'Muestra',
  'Prototipo',
  'Producción Activa',
  'Descontinuado'
] as const

export const DEFAULT_TECHNICAL_SHEET_SPECS: TechnicalSheetSpecifications = {
  corte: {
    cintilla: '',
    carnuza_chinela: '',
    forro: '',
    piel_corte_1: '',
    piel_corte_2: '',
    piel_corte_3: '',
    piel_corte_4: '',
    entretela_tubo: '',
    entretela_chinela: '',
    entretela_talon: '',
    entretela_c_seg: '',
    pellon: '',
    empalme: '',
    rebajado_tubo: '',
    rebajado_chinela: '',
    rebajado_talon: ''
  },
  bordados: {
    bordado_tubo: '',
    bordado_chinela: '',
    bordado_calzador: '',
    bordado_oreja: '',
    bordado_logo: '',
    hilo_bordado_tubo: '',
    hilo_bordado_chinela: '',
    hilo_bordado_calzador: '',
    hilo_bordado_oreja: '',
    hilo_logo: '',
    hilo_armado: '',
    hilo_sobrecostura: ''
  },
  accesorios: {
    vivo: '',
    ribete: '',
    estoperol: '',
    herraje: '',
    acc_1: '',
    acc_2: '',
    acc_3: '',
    acc_4: ''
  },
  suela_estructura: {
    puntera: '',
    planta: '',
    contrafuerte: '',
    casco: '',
    suela: '',
    cambrellon: '',
    cerco: '',
    herradura: '',
    landis: '',
    espinazo: '',
    firme: '',
    tacon: '',
    stein: '',
    acabado: '',
    cierre: '',
    cantos: ''
  },
  empaque: {
    plantilla: '',
    transfer: '',
    caja: '',
    serigrafia: '',
    bolsa: '',
    soporte: '',
    asadera: '',
    papel_relleno: '',
    colgante: ''
  },
  otros: {
    grabado_suela: '',
    barranca: '',
    notas: ''
  }
}

export function createEmptyTechnicalSheetSpecs(): TechnicalSheetSpecifications {
  return {
    corte: { ...DEFAULT_TECHNICAL_SHEET_SPECS.corte },
    bordados: { ...DEFAULT_TECHNICAL_SHEET_SPECS.bordados },
    accesorios: { ...DEFAULT_TECHNICAL_SHEET_SPECS.accesorios },
    suela_estructura: { ...DEFAULT_TECHNICAL_SHEET_SPECS.suela_estructura },
    empaque: { ...DEFAULT_TECHNICAL_SHEET_SPECS.empaque },
    otros: { ...DEFAULT_TECHNICAL_SHEET_SPECS.otros }
  }
}

export function mergeTechnicalSheetSpecs(
  partial?: TechnicalSheetSpecifications | null
): TechnicalSheetSpecifications {
  return {
    corte: { ...DEFAULT_TECHNICAL_SHEET_SPECS.corte, ...(partial?.corte || {}) },
    bordados: { ...DEFAULT_TECHNICAL_SHEET_SPECS.bordados, ...(partial?.bordados || {}) },
    accesorios: { ...DEFAULT_TECHNICAL_SHEET_SPECS.accesorios, ...(partial?.accesorios || {}) },
    suela_estructura: {
      ...DEFAULT_TECHNICAL_SHEET_SPECS.suela_estructura,
      ...(partial?.suela_estructura || {})
    },
    empaque: { ...DEFAULT_TECHNICAL_SHEET_SPECS.empaque, ...(partial?.empaque || {}) },
    otros: { ...DEFAULT_TECHNICAL_SHEET_SPECS.otros, ...(partial?.otros || {}) }
  }
}

export function formatNextTechnicalSheetFolio(lastFolio?: string | null): string {
  let nextNum = 1
  if (lastFolio) {
    const match = String(lastFolio).match(/(\d+)/)
    if (match) {
      nextNum = parseInt(match[1], 10) + 1
    }
  }
  return `FT-MDL-${String(nextNum).padStart(3, '0')}`
}
