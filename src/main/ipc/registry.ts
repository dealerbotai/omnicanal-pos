import { ensureDefaultSqliteProviderRegistered } from '../db/providers/sqlite'
import { ensureDefaultChannelConnectorsRegistered } from '../modules/channels/connectors/default-connectors'
import { registerAdminDashboardHandlers } from './admin-dashboard.handler'
import { registerAssistantHandlers } from './assistant.handler'
import { registerAuditHandlers } from './audit.handler'
import { registerAuthHandlers } from './auth.handler'
import { registerBiometricHandlers } from './biometric.handler'
import { registerChannelHandlers } from './channels.handler'
import { registerCodiHandlers } from './codi.handler'
import { registerCustomerHandlers } from './customers.handler'
import { registerExportHandlers } from './export.handler'
import { registerHrHandlers } from './hr.handler'
import { registerImportHandlers } from './import.handler'
import { registerInventoryHandlers } from './inventory.handler'
import { registerLabelHandlers } from './labels.handler'
import { registerLaundryHandlers } from './laundry.handler'
import { registerLicenseHandlers } from './licenses.handler'
import { registerProductionHandlers } from './production.handler'
import { registerProductHandlers } from './products.handler'
import { registerPurchaseHandlers } from './purchases.handler'
import { registerReportHandlers } from './reports.handler'
import { registerSalesHandlers } from './sales.handler'
import { registerSessionHandlers } from './sessions.handler'
import { registerSupplierHandlers } from './suppliers.handler'
import { registerSyncHandlers } from './sync.handler'
import { registerSystemHandlers } from './system.handler'
import { registerTanneryHandlers } from './tannery.handler'
import { registerTechnicalSheetsHandlers } from './technical-sheets.handler'
import { registerTicketsHandlers } from './tickets.handler'
import { registerTransferHandlers } from './transfers.handler'
import { registerUpdaterHandlers } from './updater.handler'
import { registerWarehouseHandlers } from './warehouses.handler'
import { registerWindowHandlers } from './window.handler'

/**
 * Raíz de composición IPC (Composition Root — OCP / SRP / DIP).
 * Todos los módulos registran sus canales mediante `registerModularIpcHandler`
 * con políticas declarativas propias de permisos, multi-tenancy, auditoría y tombstones,
 * sin monkey-patching global sobre `ipcMain.handle` ni expresiones regulares.
 */
export function registerIpcHandlers(): void {
  ensureDefaultSqliteProviderRegistered()
  ensureDefaultChannelConnectorsRegistered()

  registerInventoryHandlers()
  registerImportHandlers()
  registerSystemHandlers()
  registerWindowHandlers()
  registerProductHandlers()
  registerSalesHandlers()
  registerCodiHandlers()
  registerSyncHandlers()
  registerWarehouseHandlers()
  registerTransferHandlers()
  registerChannelHandlers()
  registerSessionHandlers()
  registerAuthHandlers()
  registerExportHandlers()
  registerCustomerHandlers()
  registerSupplierHandlers()
  registerPurchaseHandlers()
  registerReportHandlers()
  registerAssistantHandlers()
  registerLabelHandlers()
  registerLaundryHandlers()
  registerLicenseHandlers()
  registerBiometricHandlers()
  registerUpdaterHandlers()
  registerProductionHandlers()
  registerHrHandlers()
  registerTanneryHandlers()
  registerAuditHandlers()
  registerAdminDashboardHandlers()
  registerTechnicalSheetsHandlers()
  registerTicketsHandlers()
}
