import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveOperationsService } from '../modules/operations/operations.service'
import { syncQueueToSupabase } from '../services/cloud-sync.service'

export function registerHrHandlers(): void {
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.departmentsList, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.departmentsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.departmentSave,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'DEPARTMENTS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().hr.departmentSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.departmentDelete,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'DEPARTMENTS_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'hr_departments',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().hr.departmentDelete(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.employeesList, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.employeesList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.employeeGetById, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.employeeGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.employeeSave,
      permission: 'hr.manage',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'hr',
        action: 'EMPLOYEES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    async (params) => {
      const saved = await resolveOperationsService().hr.employeeSave(params)
      if (params?.createSystemUser && params.tenantId && params.tenantId !== 'system') {
        syncQueueToSupabase({ tenantId: params.tenantId, forceFull: true }).catch(() => {})
      }
      return saved
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.employeeDelete,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'EMPLOYEES_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'hr_employees',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().hr.employeeDelete(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.incidentsList, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.incidentsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.incidentSave,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'INCIDENTS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().hr.incidentSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.incidentDelete,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'INCIDENTS_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'hr_incidents',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().hr.incidentDelete(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.payrollsList, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.payrollsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.payrollSave,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'PAYROLLS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().hr.payrollSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.hr.payrollUpdateStatus,
      permission: 'hr.manage',
      mutation: {
        module: 'hr',
        action: 'PAYROLLS_UPDATESTATUS',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().hr.payrollUpdateStatus(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.hr.stats, permission: 'hr.view' },
    (params) => resolveOperationsService().hr.stats(params)
  )
}
