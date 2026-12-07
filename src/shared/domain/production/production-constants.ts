import type {
  ProductionDepartmentStage,
  ProductionMaterialCategory
} from '../../types/contracts/production.contract'

export const PRODUCTION_STAGE_ORDER: readonly ProductionDepartmentStage[] = [
  'programado',
  'corte',
  'pespunte',
  'montado',
  'ensuelado',
  'adorno_empaque',
  'terminado'
] as const

export const PRODUCTION_STAGE_LABELS: Record<ProductionDepartmentStage, string> = {
  programado: 'Programado',
  corte: 'Corte',
  pespunte: 'Pespunte',
  montado: 'Montado',
  ensuelado: 'Ensuelado',
  adorno_empaque: 'Adorno y Empaque',
  terminado: 'Terminado'
}

export const PRODUCTION_MATERIAL_CATEGORIES: ReadonlyArray<{
  value: ProductionMaterialCategory
  label: string
}> = [
  { value: 'corte', label: 'Corte (Pieles, Sintéticos, Lonas)' },
  { value: 'forro', label: 'Forro (Textil, Sintético, Porcino)' },
  { value: 'suela', label: 'Suela (Ranil, TR, PVC, Huella)' },
  { value: 'planta', label: 'Planta, Celaste y Contrafuerte' },
  { value: 'pegamento_quimico', label: 'Pegamentos, Solventes y Químicos' },
  { value: 'herraje_adorno', label: 'Hebillas, Hilos, Ojillos y Adornos' },
  { value: 'empaque', label: 'Cajas, Papel China y Etiquetas' }
] as const
