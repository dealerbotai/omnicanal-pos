import type {
  TechnicalSheetBomItem,
  TechnicalSheetIndirectCostItem,
  TechnicalSheetLaborItem,
  TechnicalSheetPartPhotos,
  TechnicalSheetRow,
  TechnicalSheetSpecifications
} from '../../../../shared/types/contracts/technical-sheets.contract'
import type { TransactionContext } from './data-provider.port'

export interface PersistTechnicalSheetRecord {
  id: string
  tenantId: string
  productId: string | null
  modelName: string
  folio: string
  projectName: string | null
  stage: string
  designId: string | null
  customerRef: string | null
  colorName: string | null
  line: string | null
  lastCode: string | null
  gender: string | null
  photos: TechnicalSheetPartPhotos
  specifications: TechnicalSheetSpecifications
  bomItems: TechnicalSheetBomItem[]
  laborItems: TechnicalSheetLaborItem[]
  indirectCostItems: TechnicalSheetIndirectCostItem[]
  totalMaterialsCostPerPair: number
  totalLaborCostPerPair: number
  totalIndirectCostPerPair: number
  realizoName: string | null
  recibioName: string | null
  notes: string | null
  timestamp: string
}

/**
 * Puerto de Repositorio para Fichas Técnicas y Explosión de Materiales BOM (DIP / ISP / LSP).
 */
export interface ITechnicalSheetsRepository {
  list(params: { tenantId: string; search?: string }): Promise<TechnicalSheetRow[]>

  getById(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<TechnicalSheetRow | null>

  getByModel(
    params: { tenantId: string; modelName: string },
    tx?: TransactionContext
  ): Promise<TechnicalSheetRow | null>

  findLatestFolio(tenantId: string, tx?: TransactionContext): Promise<string | null>

  upsert(record: PersistTechnicalSheetRecord, tx?: TransactionContext): Promise<TechnicalSheetRow>

  delete(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<{ success: boolean; id: string }>

  /**
   * Consulta existencias actuales del insumo en el almacén de materiales de producción
   * (por `materialId` o `materialCode`) sin acoplar el motor BOM a SQLite.
   */
  findMaterialStockOnHand(
    params: { tenantId: string; materialId?: string | null; materialCode?: string | null },
    tx?: TransactionContext
  ): Promise<number>
}
