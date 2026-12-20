/**
 * Fachada compuesta del contrato `PosApi` (`window.posApi`) bajo el Principio de
 * Segregación de Interfaces (ISP).
 *
 * Todos los contratos y DTOs viven ahora particionados por dominio en `./contracts/*`:
 *  - `sales.contract.ts` (Ventas y Cobranza POS)
 *  - `commercial.contract.ts` (Productos, Inventario, Almacenes, Traspasos, Turnos, Clientes, Proveedores, Compras)
 *  - `channels-and-reports.contract.ts` (Canales Omnicanal, Etiquetas, Import/Export, Reportes, Dashboard)
 *  - `production.contract.ts` (Pedidos, Programación, Tarjetas Viajeras, Insumos, Control de Planta)
 *  - `technical-sheets.contract.ts` (Fichas Técnicas y Explosión BOM)
 *  - `operations.contract.ts` (Lavandería, Tenería, Recursos Humanos LFT, Biometría Híbrida)
 *  - `platform.contract.ts` (Auth, Licencias, Sincronización, Auditoría, Sistema, Updater, OmniAsistente)
 */

import type {
  AdminDashboardApiContract,
  AssistantApiContract,
  AuditApiContract,
  AuthApiContract,
  BiometricApiContract,
  ChannelsApiContract,
  CodiApiContract,
  CustomersApiContract,
  DirectPrintApiContract,
  ExportDataApiContract,
  HrApiContract,
  ImportApiContract,
  InventoryApiContract,
  LabelsApiContract,
  LaundryApiContract,
  LicensesApiContract,
  OwnServerConfigInfo,
  PosRealtimeChannel,
  PosRealtimeEventPayloadMap,
  ProductionApiContract,
  ProductsApiContract,
  PurchasesApiContract,
  ReportsApiContract,
  SalesApiContract,
  SessionsApiContract,
  SuppliersApiContract,
  TicketsApiContract,
  SyncApiContract,
  SystemApiContract,
  TanneryApiContract,
  TechnicalSheetsApiContract,
  TransfersApiContract,
  UpdaterApiContract,
  WarehousesApiContract,
  WindowControlsApiContract
} from './contracts'

export * from './contracts'

export type PosApi = {
  auth: AuthApiContract
  inventory: InventoryApiContract
  products: ProductsApiContract
  sales: SalesApiContract
  /** CobroDirecto: cobro CoDi vía API de pey (Hackatón México 2026). */
  codi: CodiApiContract
  exportData: ExportDataApiContract
  sync: SyncApiContract
  import: ImportApiContract
  system: SystemApiContract
  windowControls: WindowControlsApiContract
  warehouses: WarehousesApiContract
  transfers: TransfersApiContract
  channels: ChannelsApiContract
  sessions: SessionsApiContract
  customers: CustomersApiContract
  suppliers: SuppliersApiContract
  purchases: PurchasesApiContract
  reports: ReportsApiContract
  assistant: AssistantApiContract
  labels: LabelsApiContract
  laundry: LaundryApiContract
  ownServerConfig: OwnServerConfigInfo
  licenses: LicensesApiContract
  updater: UpdaterApiContract
  biometric: BiometricApiContract
  production: ProductionApiContract
  hr: HrApiContract
  tannery: TanneryApiContract
  audit: AuditApiContract
  adminDashboard: AdminDashboardApiContract
  technicalSheets: TechnicalSheetsApiContract
  tickets: TicketsApiContract
  directPrint: DirectPrintApiContract
  on: PosRealtimeOnFn
}

export interface PosRealtimeOnFn {
  <C extends PosRealtimeChannel>(
    channel: C,
    listener: (event: unknown, data: PosRealtimeEventPayloadMap[C]) => void
  ): () => void
  <T>(
    channel: PosRealtimeChannel,
    listener: (event: unknown, data: T) => void
  ): () => void
}
