import type { Permission, Role } from '../../auth/permissions'
import type { BiometricEvent, BiometricHardwareStatus } from './operations.contract'

/**
 * Contratos segregados de Plataforma, Seguridad/Auth, Licencias, Sincronización,
 * Auditoría, Sistema, Auto-Updater y Copiloto OmniAsistente (ISP).
 */

export type AuthSession = {
  userId: string
  tenantId: string
  username: string
  displayName: string
  role: Role
  permissions: Permission[]
  customPermissions?: Permission[] | null
  lastLoginAt?: string | null
  allowedModules?: string[]
  tenantAllowedModules?: string[]
  isSuperAdmin?: boolean
}

export type AuthUserInput = {
  tenantId: string
  id?: string
  username: string
  displayName?: string | null
  role: Role
  password?: string
  isActive?: boolean
  allowedModules?: string[] | null
  customPermissions?: Permission[] | null
}

export type UserAccountRow = {
  id: string
  tenantId: string
  username: string
  displayName: string
  role: Role
  isActive: number
  allowedModules?: string[] | null
  customPermissions?: Permission[] | null
  lastLoginAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface AuthApiContract {
  login: (params: {
    username: string
    password: string
    tenantId?: string
    licenseKey?: string
  }) => Promise<AuthSession>
  logout: () => Promise<{ ok: boolean }>
  session: () => Promise<AuthSession | null>
  usersList: (params: { tenantId: string }) => Promise<UserAccountRow[]>
  usersSave: (params: AuthUserInput) => Promise<UserAccountRow | null>
}

export type TenantLicenseInfo = {
  id: string
  slug: string
  name: string
  isActive: boolean
  plan: 'trial' | 'starter' | 'business' | 'enterprise'
  licenseKey?: string | null
  licenseStatus: 'active' | 'trial' | 'expired' | 'suspended'
  licenseExpiresAt?: string | null
  allowedModules: string[]
  maxUsers: number
  maxWarehouses: number
  adminUser?: {
    id: string
    username: string
    displayName: string
    isActive: boolean
    allowedModules?: string[]
    customPermissions?: Permission[] | null
  } | null
  createdAt: string
  updatedAt: string
  supabaseSyncStatus?: string | null
}

export type SaveTenantLicenseInput = {
  tenantId?: string
  slug: string
  name: string
  isActive?: boolean
  plan: 'trial' | 'starter' | 'business' | 'enterprise'
  licenseKey?: string
  licenseStatus?: 'active' | 'trial' | 'expired' | 'suspended'
  licenseExpiresAt?: string | null
  allowedModules: string[]
  maxUsers?: number
  maxWarehouses?: number
  adminUsername?: string
  adminPassword?: string
  adminDisplayName?: string
  adminAllowedModules?: string[]
  adminCustomPermissions?: Permission[] | null
}

export interface LicensesApiContract {
  list: () => Promise<TenantLicenseInfo[]>
  save: (input: SaveTenantLicenseInput) => Promise<TenantLicenseInfo>
  delete: (params: { tenantId: string }) => Promise<{ ok: boolean }>
  testSupabase: () => Promise<{
    ok: boolean
    status: string
    projectRef: string
    message: string
    latencyMs?: number
  }>
  syncSupabase: () => Promise<{ ok: boolean; syncedCount: number; message: string }>
}

export type SyncBridgeMode = 'auto' | 'hub' | 'client'

export interface SyncBridgeConfigInfo {
  mode: SyncBridgeMode
  hubEnabled: boolean
  hubPort: number
  remoteHubUrl: string
  fallbackHubUrl: string
  sharedToken: string
  serverRunning: boolean
  serverPort: number | null
  serverError: string | null
  hostname: string
  tailscaleIp: string | null
  tailscaleUrl: string | null
  lanIps: string[]
  lanUrls: string[]
  docsCount: number
  lastUpdatedAt: string | null
}

export interface SaveSyncBridgeConfigInput {
  mode?: SyncBridgeMode
  hubEnabled?: boolean
  hubPort?: number
  remoteHubUrl?: string
  fallbackHubUrl?: string
  sharedToken?: string
}

export interface SyncBridgeTestResult {
  ok: boolean
  url: string
  latencyMs?: number
  hostname?: string
  docsCount?: number
  lastUpdatedAt?: string | null
  message: string
}

export interface SyncRecentItem {
  id: string
  entityType: string
  entityId: string
  operation: string
  status: string
  attempts: number
  lastError: string | null
  updatedAt: string
}

export interface SyncStatusSummary {
  pending: number
  byStatus: Record<string, number>
  lastError: string | null
  lastAttemptAt: string | null
  recent: SyncRecentItem[]
  isOnline?: boolean
}

export interface SyncCloudResult {
  ok: boolean
  isOnline?: boolean
  processedCount?: number
  pulledCount?: number
  message?: string
  [key: string]: unknown
}

export interface SyncApiContract {
  queueSize: (params: { tenantId: string }) => Promise<number>
  getStatus: (params: { tenantId: string }) => Promise<SyncStatusSummary>
  runNow: (params: {
    tenantId: string
    forceFull?: boolean
  }) => Promise<{ processed: number; pulled?: number; cloud?: SyncCloudResult }>
  getBridgeConfig: () => Promise<SyncBridgeConfigInfo>
  saveBridgeConfig: (params: SaveSyncBridgeConfigInput) => Promise<SyncBridgeConfigInfo>
  testBridgeConnection: (params?: { url?: string }) => Promise<SyncBridgeTestResult>
}

export type CompanySizeRangePreset = {
  id: string
  label: string
  minSize: number
  maxSize: number
  allowHalfSizes?: boolean
  defaultDistribution?: Record<string, number>
}

export type CompanyColorItem = {
  id: string
  code: string
  name: string
  hex: string
  category?: string
  isActive: boolean
}

export type CompanyDynamicParam = {
  key: string
  label: string
  value: string
  unit?: string
  category: 'fiscal' | 'comercial' | 'produccion' | 'operacion' | 'rrhh'
  description?: string
}

export type CompanyDynamicConfig = {
  tenantId: string
  companyName: string
  legalName: string
  slogan: string
  taxId: string
  logoDataUrl: string | null
  letterheadHeader: string
  letterheadSubheader: string
  letterheadFooter: string
  ticketHeaderLines: string[]
  ticketFooterNotice: string
  addressLine1: string
  addressLine2: string
  cityState: string
  phonePrimary: string
  phoneSecondary: string
  email: string
  website: string
  minSize: number
  maxSize: number
  allowHalfSizes: boolean
  sizePresets: CompanySizeRangePreset[]
  colorsCatalog: CompanyColorItem[]
  dynamicParams: CompanyDynamicParam[]
  updatedAt?: string
}

export type SaveCompanyDynamicConfigInput = Partial<CompanyDynamicConfig> & {
  tenantId?: string
}

export interface ExcelSheetData {
  sheetName: string
  headers: string[]
  rows: (string | number | boolean | null)[][]
  totalRows: number
  totalCols: number
}

export interface ExcelWorkbookInfo {
  ok: boolean
  filePath: string
  fileName: string
  fileSize: number
  sheetNames: string[]
  activeSheetData?: ExcelSheetData
  error?: string
}

export interface PredefinedExcelFile {
  name: string
  path: string
  size: number
  description: string
}

export interface TenantContextSummary {
  tenantId: string
  warehouseId: string
  roleType: 'warehouse' | 'pos' | 'mixed'
  companyName: string
  logoDataUrl: string | null
}

export interface SystemStatsSummary {
  products: number
  units: number
  lowStock: number
  salesToday: number
  salesTodayTotal: number
  pendingSync: number
}

export type WindowStateInfo = {
  isMaximized: boolean
  isFullScreen: boolean
  isMac: boolean
}

export interface WindowControlsApiContract {
  state: () => Promise<WindowStateInfo | null>
  minimize: () => Promise<void>
  toggleMaximize: () => Promise<WindowStateInfo | null>
  close: () => Promise<void>
  onStateChanged: (listener: (state: WindowStateInfo) => void) => () => void
}

export interface SystemApiContract {
  getTenantContext: () => Promise<TenantContextSummary | null>
  health: () => Promise<{ ok: boolean; version: string }>
  stats: (params: { tenantId: string }) => Promise<SystemStatsSummary>
  getCompanyConfig: (params?: { tenantId?: string }) => Promise<CompanyDynamicConfig>
  saveCompanyConfig: (params: SaveCompanyDynamicConfigInput) => Promise<CompanyDynamicConfig>
  pickImageDataUrl: () => Promise<{
    ok: boolean
    canceled?: boolean
    dataUrl?: string
    filename?: string
  }>
  readClipboard: (params?: {
    includeImage?: boolean
    includeText?: boolean
  }) => Promise<{
    ok: boolean
    text: string
    imageDataUrl: string | null
  }>
  openExcelViewerWindow: (filePath?: string) => Promise<{ ok: boolean }>
  selectExcelFileDialog: () => Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>
  selectQdfFileDialog: () => Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>
  parseExcelFile: (params: { filePath: string; sheetName?: string }) => Promise<ExcelWorkbookInfo>
  getPredefinedExcelFiles: () => Promise<PredefinedExcelFile[]>
}

export type AuditSeverity = 'INFO' | 'WARN' | 'SECURITY' | 'ERROR'

export type AuditLogRow = {
  id: string
  tenantId: string
  userId?: string | null
  username: string
  userRole: string
  action: string
  module: string
  severity: AuditSeverity
  entityType?: string | null
  entityId?: string | null
  description: string
  detailsJson?: string | null
  ipAddress?: string | null
  status: 'success' | 'failed' | 'blocked'
  createdAt: string
}

export type RecordAuditLogInput = {
  tenantId: string
  userId?: string | null
  username: string
  userRole: string
  action: string
  module: string
  severity?: AuditSeverity
  entityType?: string | null
  entityId?: string | null
  description: string
  details?: Record<string, unknown> | null
  ipAddress?: string | null
  status?: 'success' | 'failed' | 'blocked'
}

export type ListAuditLogsQuery = {
  tenantId: string
  module?: string
  severity?: AuditSeverity
  username?: string
  search?: string
  startDate?: string
  endDate?: string
  limit?: number
  offset?: number
}

export interface AuditApiContract {
  list: (query: ListAuditLogsQuery) => Promise<{ items: AuditLogRow[]; total: number }>
  record: (input: RecordAuditLogInput) => Promise<AuditLogRow>
  stats: (params: { tenantId: string }) => Promise<{
    totalLogs: number
    infoCount: number
    warnCount: number
    securityCount: number
    errorCount: number
    recent24hCount: number
  }>
}

export interface UpdaterApiContract {
  check: () => Promise<{ ok: boolean; updateInfo?: Record<string, unknown> | null; message?: string }>
  download: () => Promise<{ ok: boolean; message?: string }>
  install: () => Promise<{ ok: boolean }>
}

export type AssistantConfigInfo = {
  provider: 'gemini' | 'groq'
  configured: boolean
  maskedKey: string
  groqMaskedKey: string
  hasGeminiKey: boolean
  hasGroqKey: boolean
  model: string
  source: 'tenant_db' | 'env' | 'none'
}

export type AssistantPendingAction = {
  type: 'create_transfer'
  title: string
  summary: string
  payload: {
    tenantId: string
    fromWarehouseId: string
    fromWarehouseName: string
    toWarehouseId: string
    toWarehouseName: string
    items: {
      productId: string
      variantId?: string | null
      sku: string
      name: string
      qty: number
    }[]
    notes?: string | null
  }
}

export type OmniAssistantResponse = {
  ok: boolean
  mode: 'gemini' | 'groq' | 'offline_local'
  transcription?: string | null
  reply: string
  intent:
    | 'STOCK_QUERY'
    | 'PRODUCT_SEARCH'
    | 'TRANSFER_DRAFT'
    | 'SALES_REPORT'
    | 'GENERAL_HELP'
  highlights?: { label: string; value: string }[]
  pendingAction?: AssistantPendingAction | null
}

export interface AssistantApiContract {
  getConfig: (params?: { tenantId?: string }) => Promise<AssistantConfigInfo>
  saveConfig: (params: {
    tenantId?: string
    provider?: 'gemini' | 'groq' | null
    apiKey?: string | null
    groqApiKey?: string | null
    model?: string | null
  }) => Promise<AssistantConfigInfo>
  askText: (params: {
    tenantId?: string
    warehouseId?: string
    text: string
  }) => Promise<OmniAssistantResponse>
  askAudio: (params: {
    tenantId?: string
    warehouseId?: string
    audioBase64: string
    mimeType?: string
    promptText?: string
  }) => Promise<OmniAssistantResponse>
}

export interface OwnServerConfigInfo {
  hubUrl: string
  updateFeedUrl: string
  bucketBaseUrl: string
  token: string
}

export type PosRealtimeChannel =
  | 'pos:sync:progress'
  | 'pos:biometric:event'
  | 'pos:biometric:status'
  | 'pos:updater:status'
  | 'pos:network:status'
  | 'pos:excel:load-file'
  | 'pos:window:state-changed'

export interface PosRealtimeEventPayloadMap {
  'pos:sync:progress': {
    phase: 'start' | 'done' | string
    processed?: number
    pulled?: number
    cloud?: SyncCloudResult
    [key: string]: unknown
  }
  'pos:biometric:event': BiometricEvent
  'pos:biometric:status': BiometricHardwareStatus
  'pos:updater:status': {
    status?: string
    version?: string
    progress?: number
    message?: string
    [key: string]: unknown
  }
  'pos:network:status': { isOnline: boolean }
  'pos:excel:load-file': { filePath?: string } | string
  'pos:window:state-changed': WindowStateInfo
}

export type TicketType = 'incident' | 'change_request' | 'area_request' | 'anomaly' | 'support'
export type TicketPriority = 'low' | 'medium' | 'high' | 'critical'
export type TicketStatus = 'open' | 'in_progress' | 'waiting' | 'resolved' | 'closed'

export type SupportTicket = {
  id: string
  tenantId: string
  tenantName?: string | null
  folio: string
  type: TicketType
  priority: TicketPriority
  status: TicketStatus
  title: string
  description: string | null
  module: string | null
  createdBy: string
  createdByName: string | null
  assignedTo: string | null
  assignedToName: string | null
  resolution: string | null
  createdAt: string
  updatedAt: string
  resolvedAt: string | null
  commentCount?: number
}

export type SupportTicketComment = {
  id: string
  ticketId: string
  kind: 'comment' | 'event'
  authorId: string | null
  authorName: string | null
  body: string
  isInternal: boolean
  createdAt: string
}

export interface TicketsApiContract {
  list: (params?: {
    tenantId?: string
    q?: string
    status?: TicketStatus | 'active' | ''
    type?: TicketType | ''
    priority?: TicketPriority | ''
    mine?: boolean
    assignedToMe?: boolean
    limit?: number
  }) => Promise<SupportTicket[]>
  getById: (params: {
    tenantId?: string
    id: string
  }) => Promise<{ ticket: SupportTicket; comments: SupportTicketComment[] } | null>
  create: (params: {
    tenantId?: string
    title: string
    description?: string
    type: TicketType
    priority?: TicketPriority
    module?: string
  }) => Promise<SupportTicket>
  addComment: (params: {
    tenantId?: string
    id: string
    body: string
    isInternal?: boolean
  }) => Promise<SupportTicket>
  update: (params: {
    tenantId?: string
    id: string
    status?: TicketStatus
    priority?: TicketPriority
    assignedTo?: string | null
    resolution?: string
  }) => Promise<SupportTicket>
  stats: (params?: { tenantId?: string }) => Promise<{
    total: number
    open: number
    in_progress: number
    waiting: number
    resolved: number
    closed: number
    critical: number
    unassigned: number
  }>
  agents: (params?: { tenantId?: string }) => Promise<{ id: string; name: string; role: string }[]>
}
