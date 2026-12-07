import type { IProductionRepository } from '../../../core/persistence/ports/production.repository.port'
import {
  adjustProductionMaterialStock,
  assignOrdersToSchedule,
  calculateProductionMaterialRequirements,
  createProductionMaterialDispatch,
  deleteProductionOrder,
  getProductionAnalytics,
  getProductionOrderById,
  getProductionScheduleById,
  getProductionStats,
  listProductionCards,
  listProductionDepartmentProgress,
  listProductionMaterialDispatches,
  listProductionMaterialPurchases,
  listProductionMaterials,
  listProductionMaterialSuppliers,
  listProductionOrders,
  listProductionPieceworkLogs,
  listProductionPieceworkRates,
  listProductionPiochas,
  listProductionSchedules,
  listProductionSupplierInvoices,
  listProductionWorkOrders,
  markProductionCardsPrinted,
  receiveProductionMaterialPurchase,
  registerSupplierInvoicePayment,
  saveProductionMaterial,
  saveProductionMaterialPurchase,
  saveProductionMaterialSupplier,
  saveProductionOrder,
  saveProductionPiocha,
  saveProductionSchedule,
  saveProductionSupplierInvoice,
  updateProductionCardSpecs,
  updateProductionCardStage,
  updateProductionOrderStatus
} from '../../repositories/production.repo'

/**
 * Adaptador SQLite para el puerto asíncrono `IProductionRepository` (LSP / DIP).
 * Encapsula las consultas SQLite detrás del contrato asíncrono estándar `Promise<T>`,
 * permitiendo que `ProductionApplicationService` y los handlers IPC sean agnósticos al motor DB,
 * sin romper los llamadores síncronos internos de semillas (`client.ts`) y tenería (`tannery.repo.ts`).
 */
export class SqliteProductionRepository implements IProductionRepository {
  // --- Pedidos de Producción ---
  public async listOrders(params: Parameters<IProductionRepository['listOrders']>[0]) {
    return listProductionOrders(params)
  }

  public async getOrderById(params: Parameters<IProductionRepository['getOrderById']>[0]) {
    return getProductionOrderById(params)
  }

  public async saveOrder(input: Parameters<IProductionRepository['saveOrder']>[0]) {
    return saveProductionOrder(input)
  }

  public async updateOrderStatus(
    params: Parameters<IProductionRepository['updateOrderStatus']>[0]
  ) {
    return updateProductionOrderStatus(params)
  }

  public async deleteOrder(params: Parameters<IProductionRepository['deleteOrder']>[0]) {
    return deleteProductionOrder(params)
  }

  // --- Programación Semanal, Órdenes de Trabajo y Tarjetas Viajeras ---
  public async listSchedules(params: Parameters<IProductionRepository['listSchedules']>[0]) {
    return listProductionSchedules(params)
  }

  public async getScheduleById(params: Parameters<IProductionRepository['getScheduleById']>[0]) {
    return getProductionScheduleById(params)
  }

  public async saveSchedule(input: Parameters<IProductionRepository['saveSchedule']>[0]) {
    return saveProductionSchedule(input)
  }

  public async assignOrdersToSchedule(
    params: Parameters<IProductionRepository['assignOrdersToSchedule']>[0]
  ) {
    return assignOrdersToSchedule(params)
  }

  public async listWorkOrders(params: Parameters<IProductionRepository['listWorkOrders']>[0]) {
    return listProductionWorkOrders(params)
  }

  public async listCards(params: Parameters<IProductionRepository['listCards']>[0]) {
    return listProductionCards(params)
  }

  public async updateCardStage(params: Parameters<IProductionRepository['updateCardStage']>[0]) {
    return updateProductionCardStage(params)
  }

  public async updateCardSpecs(params: Parameters<IProductionRepository['updateCardSpecs']>[0]) {
    return updateProductionCardSpecs(params)
  }

  public async markCardsPrinted(
    params: Parameters<IProductionRepository['markCardsPrinted']>[0]
  ) {
    return markProductionCardsPrinted(params)
  }

  // --- Almacén de Insumos de Producción y MRP ---
  public async listMaterials(params: Parameters<IProductionRepository['listMaterials']>[0]) {
    return listProductionMaterials(params)
  }

  public async saveMaterial(input: Parameters<IProductionRepository['saveMaterial']>[0]) {
    return saveProductionMaterial(input)
  }

  public async adjustMaterialStock(
    params: Parameters<IProductionRepository['adjustMaterialStock']>[0]
  ) {
    return adjustProductionMaterialStock(params)
  }

  public async listMaterialSuppliers(
    params: Parameters<IProductionRepository['listMaterialSuppliers']>[0]
  ) {
    return listProductionMaterialSuppliers(params)
  }

  public async saveMaterialSupplier(
    input: Parameters<IProductionRepository['saveMaterialSupplier']>[0]
  ) {
    return saveProductionMaterialSupplier(input)
  }

  public async listMaterialPurchases(
    params: Parameters<IProductionRepository['listMaterialPurchases']>[0]
  ) {
    return listProductionMaterialPurchases(params)
  }

  public async saveMaterialPurchase(
    input: Parameters<IProductionRepository['saveMaterialPurchase']>[0]
  ) {
    return saveProductionMaterialPurchase(input)
  }

  public async receiveMaterialPurchase(
    params: Parameters<IProductionRepository['receiveMaterialPurchase']>[0]
  ) {
    return receiveProductionMaterialPurchase(params)
  }

  public async calculateMaterialRequirements(
    params: Parameters<IProductionRepository['calculateMaterialRequirements']>[0]
  ) {
    return calculateProductionMaterialRequirements(params)
  }

  public async listMaterialDispatches(
    params: Parameters<IProductionRepository['listMaterialDispatches']>[0]
  ) {
    return listProductionMaterialDispatches(params)
  }

  public async createMaterialDispatch(
    input: Parameters<IProductionRepository['createMaterialDispatch']>[0]
  ) {
    return createProductionMaterialDispatch(input)
  }

  // --- Control de Planta: CxP Facturas/Remisiones, Destajos, Avances y Piochas ---
  public async listSupplierInvoices(
    params: Parameters<IProductionRepository['listSupplierInvoices']>[0]
  ) {
    return listProductionSupplierInvoices(params)
  }

  public async saveSupplierInvoice(
    input: Parameters<IProductionRepository['saveSupplierInvoice']>[0]
  ) {
    return saveProductionSupplierInvoice(input)
  }

  public async registerSupplierInvoicePayment(
    input: Parameters<IProductionRepository['registerSupplierInvoicePayment']>[0]
  ) {
    return registerSupplierInvoicePayment(input)
  }

  public async listPieceworkRates(
    params: Parameters<IProductionRepository['listPieceworkRates']>[0]
  ) {
    return listProductionPieceworkRates(params)
  }

  public async listPieceworkLogs(
    params: Parameters<IProductionRepository['listPieceworkLogs']>[0]
  ) {
    return listProductionPieceworkLogs(params)
  }

  public async listDepartmentProgress(
    params: Parameters<IProductionRepository['listDepartmentProgress']>[0]
  ) {
    return listProductionDepartmentProgress(params)
  }

  public async listPiochas(params: Parameters<IProductionRepository['listPiochas']>[0]) {
    return listProductionPiochas(params)
  }

  public async savePiocha(input: Parameters<IProductionRepository['savePiocha']>[0]) {
    return saveProductionPiocha(input)
  }

  // --- Estadísticas y Analítica ---
  public async getStats(params: Parameters<IProductionRepository['getStats']>[0]) {
    return getProductionStats(params)
  }

  public async getAnalytics(params: Parameters<IProductionRepository['getAnalytics']>[0]) {
    return getProductionAnalytics(params)
  }
}
