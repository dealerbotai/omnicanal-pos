import type { TechnicalSheetSpecifications } from '../../types/contracts/technical-sheets.contract'

export const TECHNICAL_SHEET_STAGES = [
  'Diseño',
  'Muestra',
  'Prototipo',
  'Producción Activa',
  'Descontinuado'
] as const

export const DEFAULT_TECHNICAL_SHEET_SPECS: TechnicalSheetSpecifications = {
  muestras: {
    marca: '',
    talla: '',
    moldura: '',
    construccion: '',
    corrida: '',
    scallop: ''
  },
  corte_detalle: {},
  corte: {
    cintilla: '',
    carnuza_chinela: '',
    forro: '',
    forro_tubos: '',
    forro_talon: '',
    aplicacion: '',
    cubre_cierre: '',
    forro_cubre_espinazo: '',
    corbata: '',
    forro_plantilla: '',
    relleno_planta: '',
    foleado: '',
    piel_corte_1: '',
    piel_corte_2: '',
    piel_corte_3: '',
    piel_corte_4: '',
    piel_fondo: '',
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
    laser_tubo: '',
    hilo_bordado_tubo: '',
    hilo_bordado_chinela: '',
    hilo_bordado_calzador: '',
    hilo_bordado_oreja: '',
    hilo_logo: '',
    hilo_armado: '',
    hilo_sobrecostura: '',
    armado_forro: '',
    etiqueta_textil_der: '',
    etiqueta_textil_izq: '',
    refuerzo: ''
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
    cantos: '',
    relleno_welt: '',
    cubre_espinazo: '',
    punta: '',
    mesa_cerco: '',
    mesa_tacon: ''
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
    relleno_chinela: '',
    separador_caja: '',
    papel_envolver: '',
    adicionales: '',
    colgante: ''
  },
  otros: {
    grabado_suela: '',
    serigrafia_tubo_delantero: '',
    barranca: '',
    notas: ''
  }
}

export function createEmptyTechnicalSheetSpecs(): TechnicalSheetSpecifications {
  return {
    muestras: { ...DEFAULT_TECHNICAL_SHEET_SPECS.muestras },
    corte_detalle: {},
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
    muestras: { ...DEFAULT_TECHNICAL_SHEET_SPECS.muestras, ...(partial?.muestras || {}) },
    corte_detalle: { ...(partial?.corte_detalle || {}) },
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
