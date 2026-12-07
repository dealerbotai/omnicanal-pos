/**
 * Fachada de compatibilidad retroactiva para `sales.repo.ts`.
 * La lógica de negocio reside ahora en `src/shared/domain/sales` y `src/main/modules/sales/sales.service.ts`,
 * y la persistencia SQLite en `src/main/db/providers/sqlite/sqlite-sales.repository.ts`.
 */
import { resolveSalesService } from '../../modules/sales/sales.service'
import type {
  CreateSaleInput,
  ListRecentSalesParams,
  ListSalesParams,
  RegisterCreditPaymentParams,
  SalesSummaryParams,
  VoidSaleParams
} from '../../../shared/types/contracts/sales.contract'

export { PAYMENT_LABELS } from '../../../shared/domain/sales'
export type {
  SaleItemInput,
  SalePayment,
  SalePaymentInput
} from '../../../shared/types/contracts/sales.contract'

export function createSale(input: CreateSaleInput) {
  return resolveSalesService().createSale(input)
}

export function registerCreditPayment(params: RegisterCreditPaymentParams) {
  return resolveSalesService().registerCreditPayment(params)
}

export function listRecentSales(params: ListRecentSalesParams) {
  return resolveSalesService().listRecentSales(params)
}

export function getSaleById(params: { tenantId: string; id: string }) {
  return resolveSalesService().getSaleById(params)
}

export function voidSale(params: VoidSaleParams) {
  return resolveSalesService().voidSale(params)
}

export function listSales(params: ListSalesParams) {
  return resolveSalesService().listSales(params)
}

export function salesSummary(params: SalesSummaryParams) {
  return resolveSalesService().salesSummary(params)
}
