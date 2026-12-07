import { v4 as uuidv4 } from 'uuid'
import type { ISyncOutboxPort, IUnitOfWork } from '../../core/persistence/ports/data-provider.port'
import type {
  ISalesRepository,
  PersistSaleLineRecord,
  SaleVariantSnapshot
} from '../../core/persistence/ports/sales.repository.port'
import { getDataProvider } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import {
  aggregateSaleItems,
  calculateSaleLineAmounts,
  clampDiscountPercent,
  evaluateCashCheckoutPlan,
  evaluateCreditAbatement,
  evaluateCreditCheckoutPlan,
  formatProductDisplayName,
  resolveEffectiveUnitPrice,
  round2
} from '../../../shared/domain/sales'
import type {
  CreateSaleInput,
  CreatedSaleResult,
  ListRecentSalesParams,
  ListSalesParams,
  RegisterCreditPaymentParams,
  SaleDetail,
  SaleSummaryRow,
  SalesSummaryParams,
  SalesSummaryResult,
  VoidSaleParams,
  VoidSaleResult
} from '../../../shared/types/contracts/sales.contract'

export interface SalesServiceDeps {
  readonly unitOfWork: IUnitOfWork
  readonly salesRepo: ISalesRepository
  readonly syncOutbox: ISyncOutboxPort
}

/**
 * Caso de Uso / Servicio de Aplicación de Ventas (SRP + DIP + OCP).
 * Orquesta las operaciones de negocio consumiendo únicamente puertos abstractos
 * (`IUnitOfWork`, `ISalesRepository`, `ISyncOutboxPort`) y funciones puras de dominio.
 * No importa `better-sqlite3`, ni SQL, ni detalles de transporte HTTP/IPC.
 */
export class SalesApplicationService {
  constructor(private readonly deps: SalesServiceDeps) {}

  public async createSale(input: CreateSaleInput): Promise<CreatedSaleResult> {
    const aggregatedItems = aggregateSaleItems(input.items || [])
    const discountPercent = clampDiscountPercent(input.discountPercent)
    const isCredit = Boolean(input.isCredit)

    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const customer = input.customerId
        ? await this.deps.salesRepo.findCustomerForSale(input.tenantId, input.customerId, tx)
        : null

      if (input.customerId && !customer) {
        throw new Error('El cliente seleccionado no existe')
      }

      let subtotal = 0
      let discountAmount = 0
      let taxAmount = 0
      let lineNumber = 1
      const lines: PersistSaleLineRecord[] = []

      for (const item of aggregatedItems) {
        const product = await this.deps.salesRepo.findProductForSale(
          input.tenantId,
          item.productId,
          tx
        )
        if (!product) {
          throw new Error(`Producto no encontrado (${item.productId})`)
        }

        let variant: SaleVariantSnapshot | null = null
        if (item.variantId) {
          variant = await this.deps.salesRepo.findVariantForSale(
            input.tenantId,
            item.productId,
            item.variantId,
            tx
          )
          if (!variant) {
            throw new Error(`Variante no encontrada para ${product.name}`)
          }
        } else if (product.hasVariants) {
          throw new Error(`Selecciona talla y color de ${product.name}`)
        }

        const displayName = formatProductDisplayName(product.name, variant)
        const inventory = await this.deps.salesRepo.findInventoryForSale(
          input.tenantId,
          input.warehouseId,
          item.productId,
          item.variantId,
          tx
        )

        if (product.trackInventory) {
          if (!inventory) {
            throw new Error(`Sin inventario registrado para ${displayName}`)
          }
          if (inventory.quantityAvailable < item.qty) {
            throw new Error(
              `Stock insuficiente para ${displayName} (disponible: ${inventory.quantityAvailable})`
            )
          }
        }

        const unitPrice = resolveEffectiveUnitPrice({
          explicitPriceUnit: item.explicitPriceUnit,
          isClearance: product.isClearance,
          clearancePrice: product.clearancePrice,
          variantPriceOverride: variant?.priceOverride,
          baseSalePrice: product.salePrice
        })

        const amounts = calculateSaleLineAmounts({
          qty: item.qty,
          unitPrice,
          taxRate: product.taxRate,
          discountPercent,
          isClearance: product.isClearance
        })

        subtotal = round2(subtotal + amounts.grossSubtotal)
        discountAmount = round2(discountAmount + amounts.discountAmount)
        taxAmount = round2(taxAmount + amounts.taxAmount)

        lines.push({
          id: uuidv4(),
          productId: item.productId,
          variantId: item.variantId,
          sku: variant?.sku || product.sku,
          name: displayName,
          lineNumber: lineNumber++,
          qty: item.qty,
          priceUnit: unitPrice,
          costUnit: product.costPrice,
          discountAmount: amounts.discountAmount,
          isClearance: product.isClearance ? 1 : 0,
          taxRate: product.taxRate,
          taxAmount: amounts.taxAmount,
          lineSubtotal: amounts.netSubtotal,
          lineTotal: amounts.lineTotal,
          trackInventory: product.trackInventory,
          inventoryId: inventory?.id ?? null
        })
      }

      const total = round2(subtotal - discountAmount + taxAmount)

      const paymentPlan = isCredit
        ? evaluateCreditCheckoutPlan({
            customer,
            currentOpenBalance: customer
              ? await this.deps.salesRepo.getCustomerOpenBalance(input.tenantId, customer.id, tx)
              : 0,
            rawPayments: input.payments,
            cashReceived: input.cashReceived,
            creditDaysInput: input.creditDays,
            total
          })
        : evaluateCashCheckoutPlan({
            rawPayments: input.payments,
            fallbackMethod: input.paymentMethod,
            cashReceived: input.cashReceived,
            total
          })

      const saleId = uuidv4()
      const saleNumber = await this.deps.salesRepo.nextSaleNumber(input.tenantId, tx)
      const posSessionId = await this.deps.salesRepo.findOpenSessionId(
        input.tenantId,
        input.warehouseId,
        tx
      )

      await this.deps.salesRepo.insertSaleAggregate(
        {
          id: saleId,
          tenantId: input.tenantId,
          warehouseId: input.warehouseId,
          posSessionId,
          saleNumber,
          status: paymentPlan.status,
          paymentMethod: paymentPlan.paymentMethod,
          subtotal: round2(subtotal),
          discountPercent,
          discountAmount: round2(discountAmount),
          taxAmount: round2(taxAmount),
          totalAmount: total,
          cashReceived: paymentPlan.cashTendered,
          changeAmount: paymentPlan.change,
          isCredit,
          creditDays: paymentPlan.creditDays,
          dueAt: paymentPlan.dueAt,
          paidAmount: paymentPlan.paidAmount,
          balanceDue: paymentPlan.balanceDue,
          customerId: customer?.id ?? null,
          notes: input.notes ?? null,
          lines,
          payments: paymentPlan.payments.map((p) => ({ ...p, id: uuidv4() }))
        },
        tx
      )

      await this.deps.syncOutbox.enqueue(
        {
          tenantId: input.tenantId,
          entityType: 'sale',
          entityId: saleId,
          operation: 'create',
          payload: {
            saleId,
            saleNumber,
            totalAmount: total,
            isCredit,
            creditDays: paymentPlan.creditDays,
            balanceDue: paymentPlan.balanceDue,
            customerId: customer?.id ?? null
          }
        },
        tx
      )

      return {
        id: saleId,
        saleNumber,
        status: paymentPlan.status,
        paymentMethod: paymentPlan.paymentMethod,
        payments: paymentPlan.payments,
        subtotal: round2(subtotal),
        discountPercent,
        discountAmount: round2(discountAmount),
        taxAmount: round2(taxAmount),
        totalAmount: total,
        cashReceived: paymentPlan.cashTendered,
        changeAmount: paymentPlan.change,
        isCredit,
        creditDays: paymentPlan.creditDays,
        dueAt: paymentPlan.dueAt,
        paidAmount: paymentPlan.paidAmount,
        balanceDue: paymentPlan.balanceDue,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        customerCode: customer?.code ?? null,
        customerTier: customer?.customerTier ?? 'general',
        items: lines.map((l) => ({
          productId: l.productId,
          sku: l.sku,
          name: l.name,
          qty: l.qty,
          price: l.priceUnit,
          discountAmount: l.discountAmount,
          isClearance: l.isClearance,
          lineTotal: l.lineTotal
        }))
      }
    })
  }

  public async registerCreditPayment(
    params: RegisterCreditPaymentParams
  ): Promise<SaleDetail | null> {
    await this.deps.unitOfWork.runInTransaction(async (tx) => {
      const sale = await this.deps.salesRepo.findSaleForCreditPayment(
        params.tenantId,
        params.saleId,
        tx
      )
      if (!sale) {
        throw new Error('Venta no encontrada')
      }

      const evaluated = evaluateCreditAbatement({
        saleStatus: sale.status,
        totalAmount: sale.totalAmount,
        currentPaidAmount: sale.paidAmount,
        currentBalanceDue: sale.balanceDue,
        method: params.method,
        rawAmount: params.amount
      })

      await this.deps.salesRepo.applyCreditPayment(
        {
          paymentId: uuidv4(),
          tenantId: params.tenantId,
          saleId: params.saleId,
          method: evaluated.method,
          applyAmount: evaluated.applyAmount,
          reference: params.reference ?? null,
          newPaidAmount: evaluated.newPaidAmount,
          newBalanceDue: evaluated.newBalanceDue,
          newStatus: evaluated.newStatus
        },
        tx
      )

      await this.deps.syncOutbox.enqueue(
        {
          tenantId: params.tenantId,
          entityType: 'sale',
          entityId: params.saleId,
          operation: 'update',
          payload: {
            saleId: params.saleId,
            status: evaluated.newStatus,
            paidAmount: evaluated.newPaidAmount,
            balanceDue: evaluated.newBalanceDue
          }
        },
        tx
      )
    })

    return this.deps.salesRepo.getById({ tenantId: params.tenantId, id: params.saleId })
  }

  public async voidSale(params: VoidSaleParams): Promise<VoidSaleResult> {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const sale = await this.deps.salesRepo.findSaleForVoid(params.tenantId, params.id, tx)
      if (!sale) {
        throw new Error('Venta no encontrada')
      }
      if (sale.status === 'void') {
        throw new Error('La venta ya está anulada')
      }

      await this.deps.salesRepo.voidSaleAndRestoreInventory(
        {
          tenantId: params.tenantId,
          saleId: params.id,
          warehouseId: sale.warehouseId,
          reason: params.reason ?? null
        },
        tx
      )

      await this.deps.syncOutbox.enqueue(
        {
          tenantId: params.tenantId,
          entityType: 'sale',
          entityId: params.id,
          operation: 'update',
          payload: { saleId: params.id, status: 'void' }
        },
        tx
      )

      return { ok: true, id: params.id }
    })
  }

  public async getSaleById(params: { tenantId: string; id: string }): Promise<SaleDetail | null> {
    return this.deps.salesRepo.getById(params)
  }

  public async listRecentSales(params: ListRecentSalesParams): Promise<SaleSummaryRow[]> {
    return this.deps.salesRepo.listRecent(params)
  }

  public async listSales(params: ListSalesParams): Promise<SaleSummaryRow[]> {
    return this.deps.salesRepo.list(params)
  }

  public async salesSummary(params: SalesSummaryParams): Promise<SalesSummaryResult> {
    return this.deps.salesRepo.summary(params)
  }
}

/**
 * Resuelve una instancia de `SalesApplicationService` conectada al proveedor de datos activo
 * (por defecto SQLite, intercambiable dinámicamente vía `setActiveDataProvider(...)`).
 */
export function resolveSalesService(): SalesApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const provider = getDataProvider()
  return new SalesApplicationService({
    unitOfWork: provider.unitOfWork,
    salesRepo: provider.sales,
    syncOutbox: provider.syncOutbox
  })
}
