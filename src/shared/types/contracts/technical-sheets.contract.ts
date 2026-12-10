/**
 * Contrato segregado para el módulo de Fichas Técnicas y Explosión de Materiales BOM (ISP).
 */

export interface TechnicalSheetPartPhotos {
  finished?: string
  tubo?: string
  chinela?: string
  talon?: string
  suela?: string
  other?: string[]
}

export interface TechnicalSheetCorteDetailItem {
  proveedor?: string
  comentarios?: string
}

export interface TechnicalSheetSpecifications {
  muestras?: {
    marca?: string
    talla?: string
    moldura?: string
    construccion?: string
    corrida?: string
    scallop?: string
  }
  corte_detalle?: Record<string, TechnicalSheetCorteDetailItem>
  corte?: {
    cintilla?: string
    carnuza_chinela?: string
    forro?: string
    forro_tubos?: string
    forro_talon?: string
    aplicacion?: string
    cubre_cierre?: string
    forro_cubre_espinazo?: string
    corbata?: string
    forro_plantilla?: string
    relleno_planta?: string
    foleado?: string
    piel_corte_1?: string
    piel_corte_2?: string
    piel_corte_3?: string
    piel_corte_4?: string
    piel_fondo?: string
    entretela_tubo?: string
    entretela_chinela?: string
    entretela_talon?: string
    entretela_c_seg?: string
    pellon?: string
    empalme?: string
    rebajado_tubo?: string
    rebajado_chinela?: string
    rebajado_talon?: string
  }
  bordados?: {
    bordado_tubo?: string
    bordado_chinela?: string
    bordado_calzador?: string
    bordado_oreja?: string
    bordado_logo?: string
    laser_tubo?: string
    hilo_bordado_tubo?: string
    hilo_bordado_chinela?: string
    hilo_bordado_calzador?: string
    hilo_bordado_oreja?: string
    hilo_logo?: string
    hilo_armado?: string
    hilo_sobrecostura?: string
    armado_forro?: string
    etiqueta_textil_der?: string
    etiqueta_textil_izq?: string
    refuerzo?: string
  }
  accesorios?: {
    vivo?: string
    ribete?: string
    estoperol?: string
    herraje?: string
    acc_1?: string
    acc_2?: string
    acc_3?: string
    acc_4?: string
  }
  suela_estructura?: {
    puntera?: string
    planta?: string
    contrafuerte?: string
    casco?: string
    suela?: string
    cambrellon?: string
    cerco?: string
    herradura?: string
    landis?: string
    espinazo?: string
    firme?: string
    tacon?: string
    stein?: string
    acabado?: string
    cierre?: string
    cantos?: string
    relleno_welt?: string
    cubre_espinazo?: string
    punta?: string
    mesa_cerco?: string
    mesa_tacon?: string
  }
  empaque?: {
    plantilla?: string
    transfer?: string
    caja?: string
    serigrafia?: string
    bolsa?: string
    soporte?: string
    asadera?: string
    papel_relleno?: string
    relleno_chinela?: string
    separador_caja?: string
    papel_envolver?: string
    adicionales?: string
    colgante?: string
  }
  otros?: {
    grabado_suela?: string
    serigrafia_tubo_delantero?: string
    barranca?: string
    notas?: string
  }
}

export interface TechnicalSheetBomItem {
  id: string
  materialId?: string | null
  materialCode: string
  description: string
  category?: string
  consumptionPerPair: number
  unit: string
  unitCost: number
  wastePercentage?: number
  totalCostPerPair: number
  notes?: string
}

export interface TechnicalSheetLaborItem {
  id: string
  code?: string
  concept: string
  department?: string
  costPerPair: number
  notes?: string
}

export interface TechnicalSheetIndirectCostItem {
  id: string
  concept: string
  costPerPair: number
  notes?: string
}

export interface TechnicalSheetRow {
  id: string
  tenantId: string
  productId?: string | null
  modelName: string
  folio: string
  projectName?: string | null
  stage?: string | null
  designId?: string | null
  customerRef?: string | null
  colorName?: string | null
  line?: string | null
  lastCode?: string | null
  gender?: string | null
  photosJson?: string | null
  specificationsJson?: string | null
  bomItemsJson?: string | null
  laborItemsJson?: string | null
  indirectCostItemsJson?: string | null
  photos?: TechnicalSheetPartPhotos
  specifications?: TechnicalSheetSpecifications
  bomItems?: TechnicalSheetBomItem[]
  laborItems?: TechnicalSheetLaborItem[]
  indirectCostItems?: TechnicalSheetIndirectCostItem[]
  totalMaterialsCostPerPair: number
  totalLaborCostPerPair?: number
  totalIndirectCostPerPair?: number
  realizoName?: string | null
  recibioName?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export interface SaveTechnicalSheetInput {
  tenantId: string
  id?: string
  productId?: string | null
  modelName: string
  folio?: string
  projectName?: string | null
  stage?: string | null
  designId?: string | null
  customerRef?: string | null
  colorName?: string | null
  line?: string | null
  lastCode?: string | null
  gender?: string | null
  photos?: TechnicalSheetPartPhotos
  specifications?: TechnicalSheetSpecifications
  bomItems?: TechnicalSheetBomItem[]
  laborItems?: TechnicalSheetLaborItem[]
  indirectCostItems?: TechnicalSheetIndirectCostItem[]
  totalMaterialsCostPerPair?: number
  totalLaborCostPerPair?: number
  totalIndirectCostPerPair?: number
  realizoName?: string | null
  recibioName?: string | null
  notes?: string | null
}

export interface ExplodedMaterialItem {
  materialId?: string | null
  materialCode: string
  description: string
  category?: string
  unit: string
  consumptionPerPair: number
  requiredQuantity: number
  stockOnHand: number
  deficit: number
  status: 'available' | 'deficit'
  unitCost: number
  totalProjectedCost: number
}

export interface MaterialExplosionReport {
  modelName: string
  folio: string
  pairsCount: number
  totalItemsCount: number
  shortageItemsCount: number
  totalProjectedCost: number
  materials: ExplodedMaterialItem[]
}

export interface ExplodeTechnicalSheetParams {
  tenantId: string
  sheetId?: string
  modelName?: string
  pairsCount: number
}

export interface ParsedWorkbookSheet {
  sheetName: string
  /** Contenido de la hoja en TSV (misma entrada que el portapapeles). */
  text: string
  /** Imágenes incrustadas en la hoja (data URL). `finished` = referencia principal. */
  images: { finished?: string; other: string[] }
}

export interface ParseTechnicalSheetsWorkbookResult {
  ok: boolean
  fileName: string
  sheets: ParsedWorkbookSheet[]
  error?: string
}

export interface TechnicalSheetsApiContract {
  list: (params: { tenantId: string; search?: string }) => Promise<TechnicalSheetRow[]>
  getById: (params: { tenantId: string; id: string }) => Promise<TechnicalSheetRow | null>
  getByModel: (params: { tenantId: string; modelName: string }) => Promise<TechnicalSheetRow | null>
  save: (input: SaveTechnicalSheetInput) => Promise<TechnicalSheetRow>
  delete: (params: { tenantId: string; id: string }) => Promise<{ success: boolean; id: string }>
  explode: (params: ExplodeTechnicalSheetParams) => Promise<MaterialExplosionReport>
  parseWorkbook: (params: {
    tenantId: string
    filePath: string
  }) => Promise<ParseTechnicalSheetsWorkbookResult>
}
