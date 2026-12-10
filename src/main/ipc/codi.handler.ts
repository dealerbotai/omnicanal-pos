/**
 * Controladores IPC de CobroDirecto (cobro CoDi vía API de pey).
 * Permisos: 'pos.sale' para operar cobros (igual que crear ventas);
 * 'config.view' para guardar la configuración de pey (igual que el asistente).
 *
 * NOTA: `saveConfig` no lleva política de mutación a propósito: la auditoría
 * automática registra los parámetros y la llave de pey no debe quedar en
 * `system_audit_logs`.
 */
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  ConfirmCodiSaleInput,
  ConfirmLaundryOrderPaymentInput,
  CreateCodiChargeInput,
  GetCodiChargeStatusInput,
  SaveCodiConfigInput,
  SimulateCodiPaymentInput
} from '../../shared/types/contracts/codi.contract'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCodiService } from '../modules/codi/codi.service'
import { resolveTenantId } from '../security/auth'

export function registerCodiHandlers(): void {
  registerModularIpcHandler<CreateCodiChargeInput>(
    {
      channel: IPC_CHANNELS.codi.createCharge,
      permission: 'pos.sale',
      mutation: {
        module: 'codi',
        action: 'CHARGE_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (params) => resolveCodiService().createCharge(params)
  )

  registerModularIpcHandler<GetCodiChargeStatusInput>(
    {
      channel: IPC_CHANNELS.codi.getChargeStatus,
      permission: 'pos.sale'
    },
    (params) => resolveCodiService().getChargeStatus(params)
  )

  registerModularIpcHandler<SimulateCodiPaymentInput>(
    {
      channel: IPC_CHANNELS.codi.simulatePayment,
      permission: 'pos.sale',
      mutation: {
        module: 'codi',
        action: 'CHARGE_SIMULATE_PAYMENT',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.chargeId
      }
    },
    (params) => resolveCodiService().simulatePayment(params)
  )

  registerModularIpcHandler<ConfirmCodiSaleInput>(
    {
      channel: IPC_CHANNELS.codi.confirmSale,
      permission: 'pos.sale',
      mutation: {
        module: 'sales',
        action: 'CODI_CONFIRM_SALE',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (params) => resolveCodiService().confirmSale(params)
  )

  // CobroDirecto · Lavandería: liquida una orden de servicio (LAV-...) con
  // un cobro CoDi ya confirmado. Permiso 'laundry.manage' como el cobro de
  // tickets de lavandería (ticketPay).
  registerModularIpcHandler<ConfirmLaundryOrderPaymentInput>(
    {
      channel: IPC_CHANNELS.codi.confirmLaundryOrder,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'ORDERS_CODI_PAY',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.orderId
      }
    },
    (params) => resolveCodiService().confirmLaundryOrderPayment(params)
  )

  registerModularIpcHandler<{ tenantId?: string }>(
    {
      channel: IPC_CHANNELS.codi.getConfig,
      requireSession: true
    },
    (params) => resolveCodiService().getConfig(resolveTenantId(params?.tenantId))
  )

  registerModularIpcHandler<SaveCodiConfigInput>(
    {
      channel: IPC_CHANNELS.codi.saveConfig,
      permission: 'config.view'
    },
    (params) => resolveCodiService().saveConfig(params)
  )

  registerModularIpcHandler<{ tenantId?: string }>(
    {
      channel: IPC_CHANNELS.codi.testConnection,
      permission: 'config.view'
    },
    (params) => resolveCodiService().testConnection(resolveTenantId(params?.tenantId))
  )
}
