import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  ExplodeTechnicalSheetParams,
  SaveTechnicalSheetInput
} from '../../shared/types/contracts/technical-sheets.contract'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveTechnicalSheetsService } from '../modules/technical-sheets/technical-sheets.service'
import { readTechnicalSheetsWorkbook } from '../modules/technical-sheets/workbook-reader'

/**
 * Controladores IPC declarativos del módulo de Fichas Técnicas y Explosión BOM (OCP / SRP / DIP).
 */
export function registerTechnicalSheetsHandlers(): void {
  registerModularIpcHandler<{ tenantId: string; search?: string }>(
    {
      channel: IPC_CHANNELS.technicalSheets.list,
      permission: 'production.view'
    },
    (params) => resolveTechnicalSheetsService().list(params)
  )

  registerModularIpcHandler<{ tenantId: string; id: string }>(
    {
      channel: IPC_CHANNELS.technicalSheets.getById,
      permission: 'production.view'
    },
    (params) => resolveTechnicalSheetsService().getById(params)
  )

  registerModularIpcHandler<{ tenantId: string; modelName: string }>(
    {
      channel: IPC_CHANNELS.technicalSheets.getByModel,
      permission: 'production.view'
    },
    (params) => resolveTechnicalSheetsService().getByModel(params)
  )

  registerModularIpcHandler<SaveTechnicalSheetInput>(
    {
      channel: IPC_CHANNELS.technicalSheets.save,
      permission: 'production.manage',
      mutation: {
        module: 'technicalSheets',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (input) => resolveTechnicalSheetsService().save(input)
  )

  registerModularIpcHandler<{ tenantId: string; id: string }>(
    {
      channel: IPC_CHANNELS.technicalSheets.delete,
      permission: 'production.manage',
      mutation: {
        module: 'technicalSheets',
        action: 'DELETE',
        operation: 'DELETE',
        tombstoneTable: 'product_technical_sheets',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveTechnicalSheetsService().delete(params)
  )

  registerModularIpcHandler<ExplodeTechnicalSheetParams>(
    {
      channel: IPC_CHANNELS.technicalSheets.explode,
      permission: 'production.view'
    },
    (params) => resolveTechnicalSheetsService().explodeMaterials(params)
  )

  registerModularIpcHandler<{ tenantId: string; filePath: string }>(
    {
      channel: IPC_CHANNELS.technicalSheets.parseWorkbook,
      permission: 'production.manage'
    },
    (params) => readTechnicalSheetsWorkbook(params?.filePath)
  )
}
