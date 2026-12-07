import { v4 as uuidv4 } from 'uuid'
import type { ISyncOutboxPort, IUnitOfWork } from '../../core/persistence/ports/data-provider.port'
import type { ITechnicalSheetsRepository } from '../../core/persistence/ports/technical-sheets.repository.port'
import { getDataProvider } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import {
  calculateMaterialExplosion,
  calculateTechnicalSheetCosting,
  formatNextTechnicalSheetFolio,
  mergeTechnicalSheetSpecs
} from '../../../shared/domain/technical-sheets'
import type {
  ExplodeTechnicalSheetParams,
  MaterialExplosionReport,
  SaveTechnicalSheetInput,
  TechnicalSheetRow
} from '../../../shared/types/contracts/technical-sheets.contract'

export interface TechnicalSheetsServiceDeps {
  readonly unitOfWork: IUnitOfWork
  readonly technicalSheetsRepo: ITechnicalSheetsRepository
  readonly syncOutbox: ISyncOutboxPort
}

/**
 * Caso de Uso / Servicio de Aplicación de Fichas Técnicas y Explosión BOM (SRP + DIP + OCP).
 * Completamente independiente de `better-sqlite3`: opera sobre puertos asíncronos
 * y comparte el motor matemático puro con la interfaz gráfica.
 */
export class TechnicalSheetsApplicationService {
  constructor(private readonly deps: TechnicalSheetsServiceDeps) {}

  public async list(params: { tenantId: string; search?: string }): Promise<TechnicalSheetRow[]> {
    return this.deps.technicalSheetsRepo.list(params)
  }

  public async getById(params: {
    tenantId: string
    id: string
  }): Promise<TechnicalSheetRow | null> {
    return this.deps.technicalSheetsRepo.getById(params)
  }

  public async getByModel(params: {
    tenantId: string
    modelName: string
  }): Promise<TechnicalSheetRow | null> {
    return this.deps.technicalSheetsRepo.getByModel(params)
  }

  public async save(input: SaveTechnicalSheetInput): Promise<TechnicalSheetRow> {
    const cleanModelName = (input.modelName || '').trim()
    if (!cleanModelName) {
      throw new Error('Debes especificar el nombre o código del Modelo para la Ficha Técnica.')
    }

    const costing = calculateTechnicalSheetCosting(
      input.bomItems,
      input.laborItems,
      input.indirectCostItems
    )
    const id = input.id?.trim() || uuidv4()
    const now = new Date().toISOString()

    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      let folio = input.folio?.trim() || ''
      if (!folio) {
        const latestFolio = await this.deps.technicalSheetsRepo.findLatestFolio(
          input.tenantId,
          tx
        )
        folio = formatNextTechnicalSheetFolio(latestFolio)
      }

      const saved = await this.deps.technicalSheetsRepo.upsert(
        {
          id,
          tenantId: input.tenantId,
          productId: input.productId || null,
          modelName: cleanModelName,
          folio,
          projectName: input.projectName?.trim() || null,
          stage: input.stage?.trim() || 'Producción Activa',
          designId: input.designId?.trim() || null,
          customerRef: input.customerRef?.trim() || null,
          colorName: input.colorName?.trim() || null,
          line: input.line?.trim() || null,
          lastCode: input.lastCode?.trim() || null,
          gender: input.gender?.trim() || null,
          photos: input.photos || {},
          specifications: mergeTechnicalSheetSpecs(input.specifications),
          bomItems: costing.bomItems,
          laborItems: costing.laborItems,
          indirectCostItems: costing.indirectCostItems,
          totalMaterialsCostPerPair: costing.totalMaterialsCostPerPair,
          totalLaborCostPerPair: costing.totalLaborCostPerPair,
          totalIndirectCostPerPair: costing.totalIndirectCostPerPair,
          realizoName: input.realizoName?.trim() || null,
          recibioName: input.recibioName?.trim() || null,
          notes: input.notes?.trim() || null,
          timestamp: now
        },
        tx
      )

      await this.deps.syncOutbox.enqueue(
        {
          tenantId: input.tenantId,
          entityType: 'technical_sheet',
          entityId: saved.id,
          operation: input.id ? 'update' : 'create',
          payload: {
            id: saved.id,
            folio: saved.folio,
            modelName: saved.modelName,
            totalMaterialsCostPerPair: saved.totalMaterialsCostPerPair,
            totalLaborCostPerPair: saved.totalLaborCostPerPair ?? 0,
            totalIndirectCostPerPair: saved.totalIndirectCostPerPair ?? 0
          }
        },
        tx
      )

      return saved
    })
  }

  public async delete(params: {
    tenantId: string
    id: string
  }): Promise<{ success: boolean; id: string }> {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const result = await this.deps.technicalSheetsRepo.delete(params, tx)
      if (result.success) {
        await this.deps.syncOutbox.enqueue(
          {
            tenantId: params.tenantId,
            entityType: 'technical_sheet',
            entityId: params.id,
            operation: 'delete',
            payload: { id: params.id }
          },
          tx
        )
      }
      return result
    })
  }

  public async explodeMaterials(
    params: ExplodeTechnicalSheetParams
  ): Promise<MaterialExplosionReport> {
    let sheet: TechnicalSheetRow | null = null
    if (params.sheetId) {
      sheet = await this.deps.technicalSheetsRepo.getById({
        tenantId: params.tenantId,
        id: params.sheetId
      })
    } else if (params.modelName) {
      sheet = await this.deps.technicalSheetsRepo.getByModel({
        tenantId: params.tenantId,
        modelName: params.modelName
      })
    }

    if (!sheet) {
      throw new Error(
        `No se encontró Ficha Técnica para ${params.modelName || params.sheetId || 'el modelo solicitado'}.`
      )
    }

    const bomItems = sheet.bomItems || []
    const stockByKey = new Map<string, number>()

    for (const item of bomItems) {
      const key = item.id || `${item.materialId || ''}::${item.materialCode || ''}`
      const stock = await this.deps.technicalSheetsRepo.findMaterialStockOnHand({
        tenantId: params.tenantId,
        materialId: item.materialId,
        materialCode: item.materialCode
      })
      stockByKey.set(key, stock)
    }

    return calculateMaterialExplosion({
      modelName: sheet.modelName,
      folio: sheet.folio,
      pairsCount: params.pairsCount,
      bomItems,
      resolveStockOnHand: (item) => {
        const key = item.id || `${item.materialId || ''}::${item.materialCode || ''}`
        return stockByKey.get(key) ?? 0
      }
    })
  }
}

export function resolveTechnicalSheetsService(): TechnicalSheetsApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const provider = getDataProvider()
  return new TechnicalSheetsApplicationService({
    unitOfWork: provider.unitOfWork,
    technicalSheetsRepo: provider.technicalSheets,
    syncOutbox: provider.syncOutbox
  })
}
