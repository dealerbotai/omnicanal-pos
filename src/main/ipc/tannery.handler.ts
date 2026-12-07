import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { recordAuditLog } from '../db/repositories/audit.repo'
import { resolveOperationsService } from '../modules/operations/operations.service'

export function registerTanneryHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.chemicalsList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.chemicalsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.chemicalSave,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'SAVE_CHEMICAL',
        operation: 'UPDATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.chemicalSave(input)
      recordAuditLog({
        tenantId: input.tenantId,
        username: 'Operador Tenería',
        userRole: 'admin',
        action: 'SAVE_CHEMICAL',
        module: 'tannery',
        severity: 'INFO',
        entityType: 'chemical',
        entityId: res.code,
        description: `Insumo químico de tenería guardado: ${res.name} (${res.code}). Costo unitario: $${res.unitCost}/${res.unit}.`
      })
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipesList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.recipesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipeGet,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.recipeGet(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipeSave,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'SAVE_RECIPE',
        operation: 'UPDATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.recipeSave(input)
      recordAuditLog({
        tenantId: input.tenantId,
        username: 'Químico Maestro',
        userRole: 'admin',
        action: 'SAVE_RECIPE',
        module: 'tannery',
        severity: 'INFO',
        entityType: 'recipe',
        entityId: res.code,
        description: `Receta maestra de tenería guardada: ${res.name} (${res.code}). Rendimiento estimado: ${res.expectedYieldDm2PerKg} dm2/kg.`
      })
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchesList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.batchesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchGet,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.batchGet(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchCreate,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'CREATE_BATCH',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.batchCreate(input)
      recordAuditLog({
        tenantId: input.tenantId,
        username: input.createdBy || 'Jefe de Tambores',
        userRole: 'admin',
        action: 'CREATE_BATCH',
        module: 'tannery',
        severity: 'INFO',
        entityType: 'batch',
        entityId: res.batchFolio,
        description: `Entrada de lote registrada: ${res.batchFolio}. Piel: ${res.inputWeightKg} kg (${res.hidesCount} cueros). Tambor: ${res.drumCode}.`
      })
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchRecordConsumptions,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'RECORD_CONSUMPTIONS',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.batchRecordConsumptions(input)
      if (res.hasVarianceAlert) {
        recordAuditLog({
          tenantId: input.tenantId,
          username: 'Operador de Tambores',
          userRole: 'admin',
          action: 'CHEMICAL_VARIANCE_BLOCKED',
          module: 'tannery',
          severity: 'WARN',
          entityType: 'batch',
          entityId: res.batchFolio,
          description: `ALERTA: Lote ${res.batchFolio} bloqueado por sobreconsumo de químicos superior al límite permitido de la receta maestra.`
        })
      }
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchApproveVariance,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'APPROVE_VARIANCE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.batchApproveVariance(input)
      recordAuditLog({
        tenantId: input.tenantId,
        username: input.approvedBy,
        userRole: 'admin',
        action: 'APPROVE_CHEMICAL_VARIANCE',
        module: 'tannery',
        severity: 'SECURITY',
        entityType: 'batch',
        entityId: res.batchFolio,
        description: `Autorización administrativa de sobrecosto/variación de químicos en lote ${res.batchFolio}. Justificación: ${input.justification}`
      })
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchRecordOutput,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'RECORD_OUTPUT',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    async (input) => {
      const res = await resolveOperationsService().tannery.batchRecordOutput(input)
      recordAuditLog({
        tenantId: input.tenantId,
        username: 'Medición y Selección',
        userRole: 'admin',
        action: 'RECORD_OUTPUT',
        module: 'tannery',
        severity: 'INFO',
        entityType: 'batch',
        entityId: res.batchFolio,
        description: `Salida de tenería medida: ${res.actualOutputDm2} dm2 obtenidos (${res.yieldDm2PerKg} dm2/kg). Costo real: $${res.unitCostPerDm2}/dm2 transferido al Almacén de Corte de Calzado.`
      })
      return res
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.stats,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.stats(params)
  )
}
