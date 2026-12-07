import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  CreateSaleInput,
  ListRecentSalesParams,
  ListSalesParams,
  RegisterCreditPaymentParams,
  SalesSummaryParams,
  VoidSaleParams
} from '../../shared/types/contracts/sales.contract'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveSalesService } from '../modules/sales/sales.service'

/**
 * Controladores IPC del módulo de Ventas y Cobranza POS.
 * Desacoplados de SQLite (`DIP`) y declarados con políticas explícitas de permisos y auditoría (`OCP` / `SRP`).
 */
export function registerSalesHandlers(): void {
  registerModularIpcHandler<CreateSaleInput>(
    {
      channel: IPC_CHANNELS.sales.create,
      permission: 'pos.sale',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'sales',
        action: 'CREATE',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (payload) => resolveSalesService().createSale(payload)
  )

  registerModularIpcHandler<{ tenantId: string; id: string }>(
    {
      channel: IPC_CHANNELS.sales.getById,
      permission: 'sales.view'
    },
    (params) => resolveSalesService().getSaleById(params)
  )

  registerModularIpcHandler<ListRecentSalesParams>(
    {
      channel: IPC_CHANNELS.sales.listRecent,
      permission: 'sales.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveSalesService().listRecentSales(params)
  )

  registerModularIpcHandler<VoidSaleParams>(
    {
      channel: IPC_CHANNELS.sales.void,
      permission: 'sales.void',
      mutation: {
        module: 'sales',
        action: 'VOID',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveSalesService().voidSale(params)
  )

  registerModularIpcHandler<ListSalesParams>(
    {
      channel: IPC_CHANNELS.sales.list,
      permission: 'sales.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveSalesService().listSales(params)
  )

  registerModularIpcHandler<SalesSummaryParams>(
    {
      channel: IPC_CHANNELS.sales.summary,
      permission: 'sales.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveSalesService().salesSummary(params)
  )

  registerModularIpcHandler<RegisterCreditPaymentParams>(
    {
      channel: IPC_CHANNELS.sales.payCredit,
      permission: 'pos.sale',
      mutation: {
        module: 'sales',
        action: 'PAYCREDIT',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.saleId
      }
    },
    (params) => resolveSalesService().registerCreditPayment(params)
  )
}
